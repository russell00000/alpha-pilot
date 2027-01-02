/**
 * Measures how far the engine's published numbers sit from Wall Street consensus.
 *
 * This is the acceptance test for "every security is within the vicinity of consensus
 * and defensible". Without it the question is a matter of opinion: you can open three
 * stock pages, find them reasonable, and still be wrong about the other 3,309.
 *
 * It reads what the site actually serves -- the screener's cached verdicts, the same rows
 * the Screener page renders -- rather than recomputing anything, so it measures what a
 * user sees. Consensus comes from Yahoo's quoteSummary financialData, which is the source
 * sync-fundamentals already feeds into target_consensus, so the comparison is against the
 * same series the engine blends with rather than a second opinion from somewhere else.
 *
 *   SUPABASE_URL=... SUPABASE_ANON_KEY=... bun run scripts/consensus-drift.ts [--limit 200]
 *
 * Exits non-zero if the share of covered stocks outside the tolerance band exceeds
 * --max-outside (default 10%), so it can gate a deploy.
 */
import { drift, summarize, type Pair } from "./consensus-drift-math.ts";

// The repo's tests run under bun and its functions under Deno, so read argv and env
// through whichever runtime is present rather than assuming one.
type Runtime = { args?: string[]; env?: { get(k: string): string | undefined } };
const deno = (globalThis as { Deno?: Runtime }).Deno;
const argv = deno?.args ?? process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const env = (k: string) => deno?.env?.get(k) ?? process.env[k];
const URL_ = env("SUPABASE_URL"), KEY = env("SUPABASE_ANON_KEY");
if (!URL_ || !KEY) { console.error("Set SUPABASE_URL and SUPABASE_ANON_KEY."); process.exit(2); }

const limit = Number(arg("limit", "200"));
const tolerance = Number(arg("tolerance", "0.35"));
const maxOutside = Number(arg("max-outside", "0.10"));

const verdicts = await fetch(`${URL_}/functions/v1/screener`, {
  method: "POST",
  headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({ verdicts_only: true }),
}).then(r => r.json());

const rows = Object.entries((verdicts?.valuations ?? {}) as Record<string, { fair_value: number | null; price: number | null }>)
  .filter(([, v]) => typeof v.fair_value === "number" && v.fair_value > 0)
  .slice(0, limit);

console.log(`  covered stocks read from the screener: ${Object.keys(verdicts?.valuations ?? {}).length}`);
console.log(`  sampling ${rows.length}, tolerance ±${(tolerance * 100).toFixed(0)}%\n`);

const pairs: Pair[] = [];
for (const [ticker, v] of rows) {
  const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker.replaceAll(".", "-"))}?modules=financialData`;
  try {
    const j = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } }).then(r => r.json());
    const fd = j?.quoteSummary?.result?.[0]?.financialData;
    const mean = fd?.targetMeanPrice?.raw;
    if (typeof mean === "number" && mean > 0) pairs.push({ ticker, ours: v.fair_value!, consensus: mean });
  } catch { /* a missing quote is not a drift measurement; skip it */ }
  await new Promise(r => setTimeout(r, 120));   // be polite to an unofficial endpoint
}

const report = summarize(pairs.map(drift), tolerance);
console.log(`  compared              ${report.n}`);
console.log(`  median |gap|          ${(report.median * 100).toFixed(1)}%`);
console.log(`  90th percentile       ${(report.p90 * 100).toFixed(1)}%`);
console.log(`  outside ±${(tolerance * 100).toFixed(0)}%          ${report.outside} (${(report.outsideShare * 100).toFixed(1)}%)`);
if (report.worst.length) {
  console.log(`\n  furthest from consensus:`);
  for (const w of report.worst) console.log(`    ${w.ticker.padEnd(8)} ours ${w.ours.toFixed(2).padStart(10)}   street ${w.consensus.toFixed(2).padStart(10)}   ${(w.gap * 100).toFixed(0).padStart(5)}%`);
}
if (report.outsideShare > maxOutside) {
  console.error(`\n  FAIL: ${(report.outsideShare * 100).toFixed(1)}% outside the band, limit ${(maxOutside * 100).toFixed(0)}%.`);
  process.exit(1);
}
console.log(`\n  OK`);
