/**
 * Regression panel: bun scripts/valuation-panel.ts
 * Needs VALUATION_FUNCTIONS_URL and DCF_ACCESS_TOKEN (or LOVABLE_BROWSER_SUPABASE_SESSION_JSON) in the environment; never put credentials here.
 * Paces requests for the Finnhub per-minute limit and writes the snapshot read by _shared/valuation/panel.test.ts.
 */
import { writeFileSync } from "node:fs";
const url = process.env.VALUATION_FUNCTIONS_URL;
const session = process.env.LOVABLE_BROWSER_SUPABASE_SESSION_JSON;
let token = process.env.DCF_ACCESS_TOKEN ?? (session ? JSON.parse(session).access_token : undefined);
// Optional: DCF_REFRESH_TOKEN + SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY renew an expired sign-in during long runs.
let refreshToken = process.env.DCF_REFRESH_TOKEN;
async function renew() {
  const base = process.env.SUPABASE_URL, key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!refreshToken || !base || !key) return false;
  const r = await fetch(`${base}/auth/v1/token?grant_type=refresh_token`, { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: refreshToken }) });
  if (!r.ok) return false;
  const j = await r.json(); token = j.access_token; refreshToken = j.refresh_token; return true;
}
if (!url || !token) throw new Error("Set VALUATION_FUNCTIONS_URL and an authenticated token in the environment.");
export const PANEL = ["AAPL", "MSFT", "GOOGL", "AMZN", "META", "NVDA", "AMD", "MU", "INTC", "TSLA", "KO", "PG", "JNJ", "PFE", "XOM", "CVX", "CAT", "DE", "JPM", "BAC", "O", "PLD", "NFLX", "CRWD", "SNOW"];
const watch = process.argv.includes("--watch");
const only = process.env.PANEL_TICKERS?.split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
const symbols = [...new Set(only ?? PANEL)];
if (!symbols.length || symbols.some(s => !/^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$/.test(s))) throw new Error("Invalid ticker list");
const out = process.env.PANEL_OUTPUT ?? "supabase/functions/_shared/valuation/panel.snapshot.json";
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function value(ticker: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(`${url}/valuation`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(watch ? { ticker } : { ticker, refresh: true }), signal: AbortSignal.timeout(150000) }).catch(() => null);
    const data = r ? await r.json().catch(() => ({ error: `HTTP ${r.status}` })) : { error: "transport failure" };
    if (r?.status === 401) {
      if (await renew()) continue;
      throw new Error("Valuation session expired. Worker stopped.");
    }
    if (r?.status === 403) throw new Error("Valuation access denied. Worker stopped.");
    const err = String(data.error ?? "");
    if (!/429|rate limit|busy/i.test(err)) return data; // the function words a Finnhub 429 as "Market data is busy"
    await sleep(65000);
  }
  return { error: "Finnhub rate limit persisted" };
}
// Watch uses ordinary signed-in requests, never admin force-refresh or a snapshot write.
// Run one process per provider budget. No overlapping requests or rapid polling.
while (watch) {
  const start = Date.now();
  for (const ticker of symbols) {
    const v = await value(ticker);
    console.log(JSON.stringify({ ticker, checked: new Date().toISOString(), as_of: v.as_of,
      status: v.error ? "unavailable" : v.review?.status === "pending" ? "review" :
        v.fair_value == null ? "insufficient" : v.cache?.hit ? "cached" : "updated",
      news: v.cache?.newsStatus, event: v.news_trigger_at }));
    await sleep(75000);
  }
  await sleep(Math.max(0, start + 15 * 60_000 - Date.now()));
}
const rows: Record<string, unknown>[] = [];
for (const ticker of symbols) {
  const v = await value(ticker);
  const row = v.error ? { ticker, error: v.error } : {
    ticker, engine_version: v.engine_version, type: v.classification.type, price: v.price.value, fair_value: v.fair_value, upside: v.upside, verdict: v.verdict.label, confidence: v.confidence.level,
    methods: v.methods.filter((m: any) => m.status !== "dropped" || m.default_weight > 0).map((m: any) => ({ id: m.id, status: m.status, weight: m.weight, value: m.value_per_share, reason: m.reason })), relative_vs_dcf: v.confidence?.metrics?.relative_vs_dcf ?? null,
    review: v.review ? { required: v.review.required, status: v.review.status, reason: v.review.reason } : null, erp: v.dcf_model?.wacc_build ? { rate: v.dcf_model.wacc_build.equity_risk_premium, as_of: v.dcf_model.wacc_build.erp_as_of } : null,
    ratio_components: v.methods.find((m: any) => m.id === "relative_peers")?.inputs?.components ?? [],
    peer_decisions: v.peers?.screened ?? [],
    pe_basis: v.sanity?.pe_basis ?? null, adjustments: Object.fromEntries(v.methods.filter((m: any) => m.id === "relative_peers" || m.id === "ev_sales").flatMap((m: any) => Object.entries(m.inputs?.sub_methods ?? { ev_sales: m.inputs }).map(([k, x]: [string, any]) => [k, x ? { peers: x.peers ?? [], adj: x.adjustment, r2: x.fit?.r2 ?? null, mult: x.applied_multiple, median: x.median } : null]))),
    class_flags: v.classification.flags ?? [], hysteresis: v.classification.hysteresis?.note ?? null, flags: v.flags ?? [], reverse_dcf: v.reverse_dcf?.text ?? null, wacc: v.dcf_model?.wacc_build?.wacc ?? null, warnings: v.warnings,
  };
  rows.push(row);
  console.log(JSON.stringify(row));
  if (ticker !== symbols.at(-1)) await sleep(75000);
}
writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), rows }, null, 2));
