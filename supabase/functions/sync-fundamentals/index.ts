import { consensus } from "../_shared/consensus.ts";
import { readShard } from "../_shared/pages.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const YAHOO_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// Yahoo requires a crumb + cookie for authenticated endpoints (quoteSummary, v7 quote).
let yahooCrumb: string | null = null;
let yahooCookie: string | null = null;
let yahooCrumbFetchedAt = 0;
const YAHOO_CRUMB_TTL = 30 * 60 * 1000;

async function getYahooCrumb(): Promise<{ crumb: string; cookie: string } | null> {
  const now = Date.now();
  if (yahooCrumb && yahooCookie && now - yahooCrumbFetchedAt < YAHOO_CRUMB_TTL) {
    return { crumb: yahooCrumb, cookie: yahooCookie };
  }
  try {
    const seed = await fetch("https://fc.yahoo.com/", {
      headers: { "User-Agent": YAHOO_UA, "Accept": "*/*" },
      redirect: "manual",
    });
    const setCookie = seed.headers.get("set-cookie") || "";
    const cookie = setCookie
      .split(/,(?=[^ ]+=)/)
      .map((c) => c.split(";")[0].trim())
      .filter(Boolean)
      .join("; ");
    if (!cookie) return null;
    const crumbResp = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", {
      headers: { "User-Agent": YAHOO_UA, "Cookie": cookie, "Accept": "*/*" },
    });
    if (!crumbResp.ok) return null;
    const crumb = (await crumbResp.text()).trim();
    if (!crumb || crumb.length > 32) return null;
    yahooCrumb = crumb;
    yahooCookie = cookie;
    yahooCrumbFetchedAt = now;
    return { crumb, cookie };
  } catch (e) {
    console.error("getYahooCrumb error", e);
    return null;
  }
}

type Fundamentals = {
  benchmark: ReturnType<typeof consensus>;
  symbol: string;
  sector: string | null;
  pe_ratio: number | null;
  forward_pe: number | null;
  eps: number | null;
  dividend_yield: number | null;
  revenue_growth: number | null;
  profit_margins: number | null;
  debt_to_equity: number | null;
  eps_beat_streak: number;
  eps_miss_streak: number;
  fcf_growth: number | null;
  sector_avg_pe: number | null;
  fundamental_score: number | null;
};

// Fetch Yahoo quoteSummary for a single symbol. Returns null on failure.
async function fetchOne(symbol: string, auth: { crumb: string; cookie: string }): Promise<Fundamentals | null> {
  try {
    const modules = "price,financialData,summaryProfile,earningsHistory,defaultKeyStatistics,summaryDetail,cashflowStatementHistory";
    const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol.replaceAll(".", "-"))}?modules=${modules}&crumb=${encodeURIComponent(auth.crumb)}`;
    const r = await fetch(url, {
      headers: {
        "User-Agent": YAHOO_UA,
        "Accept": "application/json",
        "Cookie": auth.cookie,
      },
    });
    if (!r.ok) return null;
    const j = await r.json();
    const result = j?.quoteSummary?.result?.[0];
    if (!result) return null;
    const fd = result.financialData || {};
    const sp = result.summaryProfile || {};
    const eh = result.earningsHistory?.history || [];
    const sd = result.summaryDetail || {};
    const ks = result.defaultKeyStatistics || {};
    const cf = result.cashflowStatementHistory?.cashflowStatements || [];

    // Current price — used to sanity-check the reported trailing P/E against
    // (price / trailingEps). Yahoo sometimes serves a stale/split-glitched
    // P/E that disagrees with the live quote.
    const currentPrice =
      typeof fd?.currentPrice?.raw === "number" ? fd.currentPrice.raw : null;

    // EPS beat/miss streaks — walk from most recent quarter backwards.
    // Yahoo returns earningsHistory in chronological order (oldest → newest),
    // so reverse to iterate newest first.
    const surprises = [...eh].reverse().map((q: any) => {
      const est = q?.epsEstimate?.raw;
      const act = q?.epsActual?.raw;
      if (typeof est !== "number" || typeof act !== "number") return null;
      if (act > est) return "beat";
      if (act < est) return "miss";
      return "match";
    });
    let beat = 0, miss = 0;
    for (const s of surprises) {
      if (s === "beat") beat++;
      else break;
    }
    for (const s of surprises) {
      if (s === "miss") miss++;
      else break;
    }

    // FCF growth YoY: compare most recent annual FCF vs. prior year.
    // Yahoo cashflowStatementHistory returns entries newest -> oldest.
    let fcfGrowth: number | null = null;
    const fcf0 = cf?.[0]?.totalCashFromOperatingActivities?.raw;
    const cap0 = cf?.[0]?.capitalExpenditures?.raw;
    const fcf1 = cf?.[1]?.totalCashFromOperatingActivities?.raw;
    const cap1 = cf?.[1]?.capitalExpenditures?.raw;
    if (typeof fcf0 === "number" && typeof fcf1 === "number") {
      // capex is reported as a negative; free cash flow = operating cash + capex.
      const cur = fcf0 + (typeof cap0 === "number" ? cap0 : 0);
      const prev = fcf1 + (typeof cap1 === "number" ? cap1 : 0);
      if (prev !== 0 && Math.abs(prev) > 1) fcfGrowth = (cur - prev) / Math.abs(prev);
    }

    // Sanity guards — Yahoo occasionally returns absurd or off-scale values
    // (e.g. gross margin misreported as net, 500% "growth" from a tiny
    // denominator, negative D/E). Nulling these keeps them out of scoring
    // rather than letting bad data inflate the fundamental score.
    const sector = sp?.sector ?? null;
    const isFinancialOrRE = sector === "Financial Services" || sector === "Real Estate";

    let peRaw =
      typeof sd?.trailingPE?.raw === "number" ? sd.trailingPE.raw : null;
    if (peRaw != null && (peRaw <= 0 || peRaw > 500)) peRaw = null;

    let fwdPe = typeof ks?.forwardPE?.raw === "number" ? ks.forwardPE.raw : null;
    if (fwdPe != null && (fwdPe <= 0 || fwdPe > 500)) fwdPe = null;

    let rev = typeof fd?.revenueGrowth?.raw === "number" ? fd.revenueGrowth.raw : null;
    // Tighter band: -80% .. +150% catches almost every legit growth story
    // and rejects the "tiny denominator" glitches (e.g. 500%+ growth from
    // a comp that was near zero).
    if (rev != null && (rev > 1.5 || rev < -0.8)) rev = null;

    let margin = typeof fd?.profitMargins?.raw === "number" ? fd.profitMargins.raw : null;
    // Net margin realistic ceiling: ~40% for non-financials, ~60% for
    // financials/REITs. Values above these usually reflect Yahoo returning
    // a gross or operating margin instead of net.
    if (margin != null) {
      const ceiling = isFinancialOrRE ? 0.6 : 0.4;
      if (margin > ceiling || margin < -1) margin = null;
    }

    let de = typeof fd?.debtToEquity?.raw === "number" ? fd.debtToEquity.raw : null;
    // Negative equity or nonsense multiples → null. Yahoo reports D/E as
    // percentage (e.g. 79.5 for 0.795); scoring handles the /100.
    if (de != null && (de < 0 || de > 2000)) de = null;

    let eps = typeof ks?.trailingEps?.raw === "number" ? ks.trailingEps.raw : null;
    let divYield = typeof sd?.dividendYield?.raw === "number" ? sd.dividendYield.raw * 100 : null;
    if (divYield != null && (divYield < 0 || divYield > 30)) divYield = null;

    // Cross-check trailingPE against (price / eps). If they disagree by
    // more than 25%, trust the derived value or drop it entirely.
    if (peRaw != null && currentPrice != null && eps != null && eps > 0) {
      const derived = currentPrice / eps;
      if (derived > 0 && derived < 500) {
        const diff = Math.abs(peRaw - derived) / derived;
        if (diff > 0.25) peRaw = derived; // prefer live-derived P/E
      }
    }

    return {
      symbol,
      sector,
      benchmark: consensus(fd, result.price?.currency ?? sd.currency ?? "", currentPrice),
      pe_ratio: peRaw,
      forward_pe: fwdPe,
      eps,
      dividend_yield: divYield,
      revenue_growth: rev,
      profit_margins: margin,
      debt_to_equity: de,
      eps_beat_streak: beat,
      eps_miss_streak: miss,
      fcf_growth: fcfGrowth,
      sector_avg_pe: null, // filled after batch pass
      fundamental_score: null, // filled by scoreFundamental below
    };
  } catch {
    return null;
  }
}

// v2 rubric — six metrics, each -2..+2. Sum (max ±12), divide by 2 for ±6.
// P/E is sector-relative when a sector average is available.
function scoreFundamental(f: Fundamentals): number | null {
  let c = 0, n = 0;

  // Revenue growth YoY
  if (f.revenue_growth != null) {
    const g = f.revenue_growth;
    let s = 0;
    if (g >= 0.20) s = 2;
    else if (g >= 0.10) s = 1;
    else if (g < 0) s = -2;
    else if (g < 0.05) s = -1;
    c += s; n++;
  }

  // Profit margin
  if (f.profit_margins != null) {
    const m = f.profit_margins;
    let s = 0;
    if (m >= 0.25) s = 2;
    else if (m >= 0.15) s = 1;
    else if (m < 0) s = -2;
    else if (m < 0.05) s = -1;
    c += s; n++;
  }

  // P/E vs sector avg
  if (f.pe_ratio != null && f.pe_ratio > 0) {
    const p = f.pe_ratio;
    const avg = f.sector_avg_pe;
    let s = 0;
    if (avg != null && avg > 0) {
      const rel = (p - avg) / avg;
      if (rel <= -0.30) s = 2;
      else if (rel <= -0.10) s = 1;
      else if (rel >= 0.30) s = -2;
      else if (rel >= 0.10) s = -1;
    } else {
      // Fallback: fixed benchmark 20 when no sector average is known.
      if (p < 10) s = 2;
      else if (p < 15) s = 1;
      else if (p > 45) s = -2;
      else if (p > 30) s = -1;
    }
    c += s; n++;
  }

  // Debt to equity (Yahoo returns as percentage, e.g. 79.5 for 0.795)
  if (f.debt_to_equity != null) {
    const de = f.debt_to_equity > 5 ? f.debt_to_equity / 100 : f.debt_to_equity;
    const softenLeverage =
      f.sector === "Financial Services" || f.sector === "Real Estate";
    let s = 0;
    if (de <= 0.3) s = 2;
    else if (de <= 0.6) s = 1;
    else if (de > 2.0) s = -2;
    else if (de > 1.0) s = -1;
    // Financials and REITs run high leverage by design — cap the penalty
    // at -1 so their business model isn't scored as a red flag.
    if (softenLeverage && s < -1) s = -1;
    c += s; n++;
  }

  // EPS beat/miss streak
  if (f.eps_beat_streak > 0 || f.eps_miss_streak > 0) {
    let s = 0;
    if (f.eps_beat_streak >= 3) s = 2;
    else if (f.eps_beat_streak >= 2) s = 1;
    else if (f.eps_miss_streak >= 3) s = -2;
    else if (f.eps_miss_streak >= 2) s = -1;
    c += s; n++;
  }

  // Free cash flow growth YoY
  if (f.fcf_growth != null) {
    const g = f.fcf_growth;
    let s = 0;
    if (g >= 0.20) s = 2;
    else if (g >= 0.10) s = 1;
    else if (g <= -0.20) s = -2;
    else if (g < 0) s = -1;
    c += s; n++;
  }

  // Dividend yield — rewards income names (REITs/BDCs/mREITs/utilities/etc.)
  // that get punished on growth/margin metrics. Very high yields flag
  // likely-unsustainable payouts (return-of-capital traps).
  if (f.dividend_yield != null && f.dividend_yield > 0) {
    const y = f.dividend_yield; // percent, e.g. 4.5 for 4.5%
    let s = 0;
    if (y >= 4 && y <= 10) s = 2;
    else if (y >= 2 && y < 4) s = 1;
    else if (y > 10 && y <= 20) s = 1; // high but not obviously broken
    else if (y > 20) s = -1;           // unsustainable / RoC trap
    if (s !== 0) { c += s; n++; }
  }

  if (n === 0) return null;
  // Sum is now up to ±14 across 7 metrics; scale to the ±6 band.
  return (c * 6) / 14;
}

async function runBatch(symbols: string[], auth: { crumb: string; cookie: string }, concurrency = 6): Promise<Fundamentals[]> {
  const out: Fundamentals[] = [];
  let cursor = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (cursor < symbols.length) {
      const idx = cursor++;
      const sym = symbols[idx];
      const row = await fetchOne(sym, auth);
      if (row) out.push(row);
      // Small throttle to be polite to Yahoo.
      await new Promise((r) => setTimeout(r, 30));
    }
  });
  await Promise.all(workers);
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Optional body: { symbols?: string[] } lets callers refresh a subset.
    let requested: string[] | null = null;
    let offset = 0, limit = 2000;
    try {
      const text = await req.text();
      if (text) {
        const body = JSON.parse(text);
        if (Array.isArray(body?.symbols)) requested = body.symbols;
        if (typeof body?.offset === "number") offset = body.offset;
        if (typeof body?.limit === "number") limit = Math.min(body.limit, 3000);
      }
    } catch { /* ignore */ }

    let symbols: string[];
    if (requested && requested.length > 0) {
      symbols = requested.map((s) => String(s).toUpperCase());
    } else {
      // Source from securities_universe (full US-listed set), paged for sharded runs.
      const uni = await readShard(offset, limit, (from, to) => supabase
        .from("securities_universe")
        .select("symbol")
        .eq("is_active", true)
        .eq("asset_type", "stock")
        .order("symbol")
        .range(from, to));
      symbols = (uni ?? []).map((s: any) => String(s.symbol).toUpperCase());
    }

    // Dedupe.
    symbols = Array.from(new Set(symbols)).filter((s) => /^[A-Z0-9.\-]{1,10}$/.test(s));

    if (symbols.length === 0) {
      return new Response(JSON.stringify({ success: true, upserted: 0, message: "no symbols" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const auth = await getYahooCrumb();
    if (!auth) {
      return new Response(
        JSON.stringify({ error: "failed to obtain Yahoo crumb" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const rows = await runBatch(symbols, auth, 6);

    // Pull sector average P/E from the DB so P/E scoring is relative.
    // Averages the trailing P/E of every profitable ticker in each sector.
    const { data: avgRows } = await supabase
      .from("fundamentals")
      .select("sector, pe_ratio");
    const sectorSum = new Map<string, { sum: number; n: number }>();
    for (const r of avgRows ?? []) {
      const pe = (r as any).pe_ratio;
      const sec = (r as any).sector;
      if (!sec || typeof pe !== "number" || pe <= 0 || pe > 200) continue;
      const agg = sectorSum.get(sec) ?? { sum: 0, n: 0 };
      agg.sum += pe; agg.n++;
      sectorSum.set(sec, agg);
    }
    const sectorAvg = new Map<string, number>();
    for (const [sec, { sum, n }] of sectorSum) {
      if (n >= 3) sectorAvg.set(sec, sum / n);
    }

    // Score each row using sector-relative P/E.
    for (const r of rows) {
      r.sector_avg_pe = r.sector ? sectorAvg.get(r.sector) ?? null : null;
      r.fundamental_score = scoreFundamental(r);
    }

    if (rows.length > 0) {
      // Chunk upserts to keep payload small.
      const CHUNK = 200;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK);
        const stamp = new Date().toISOString();
        const quotes = chunk.flatMap(({ symbol, benchmark }) => benchmark ? [{ symbol, ...benchmark, fetched_at: stamp }] : []);
        if (quotes.length) {
          const saved = await supabase.from("target_consensus").upsert(quotes, { onConflict: "symbol" });
          if (saved.error) console.error("Consensus write failed", saved.error.code);
        }
        const slice = chunk.map(({ benchmark: _benchmark, ...r }) => ({ ...r, updated_at: stamp }));
        const { error } = await supabase
          .from("fundamentals")
          .upsert(slice, { onConflict: "symbol" });
        if (error) {
          console.error("upsert error", error);
        }
      }
    }

    return new Response(
      JSON.stringify({ success: true, requested: symbols.length, upserted: rows.length, offset, limit }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("sync-fundamentals error", err);
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});