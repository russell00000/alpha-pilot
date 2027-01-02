// screener: server-side query over the pre-computed screener_view. Applies
// filters/sort/pagination in SQL and attaches the engine's cached valuation verdict per row.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { heldForReview, UNDER_REVIEW, type Approval } from "../_shared/valuation/review-gate.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// In-memory cache. Screener results are identical for all users given the
// same filter payload, so caching the JSON response cuts DB load hard when
// many people browse at once. Keyed by the normalized request body.
type CacheEntry = { t: number; body: string };
const RESPONSE_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60 * 1000; // 60s; valuation verdicts refresh with the engine cache.
const CACHE_MAX = 500;

function cacheKey(o: Record<string, unknown>): string {
  const keys = Object.keys(o).sort();
  return JSON.stringify(keys.map((k) => [k, o[k]]));
}

// Valuation verdicts come only from the engine's cached ValuationResult (service-only `valuations` table).
type Verdict = "Undervalued" | "Fairly valued" | "Overvalued";
const VERDICT_PARAM: Record<string, Verdict> = { undervalued: "Undervalued", fairly_valued: "Fairly valued", overvalued: "Overvalued" };
type ValuationSummary = { verdict: string | null; upside: number | null; confidence: string | null; fair_value: number | null; as_of: string };
const norm = (sym: string) => sym.toUpperCase().replace(/\./g, "-");

const SORT_MAP: Record<string, string> = {
  symbol: "symbol",
  name: "name",
  sector: "sector",
  price: "price",
  change_pct: "change_pct",
  market_cap: "market_cap",
  pe_ratio: "pe_ratio",
  volume: "volume",
  dividend_yield: "dividend_yield",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
    const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    // Large-cap results held for admin review show "Valuation under review" with no numbers.
    const gateReviews = async (rows: any[]) => {
      const held = rows.filter(r => r.review_required === true);
      if (!held.length) return rows;
      const { data: approvals } = await service.from("valuation_reviews").select("ticker,status,approved_fair_value").in("ticker", held.map(r => r.ticker));
      const byT = new Map((approvals ?? []).map((a: any) => [a.ticker, a]));
      return rows.map(r => heldForReview(r.review_required, r.fair_value, byT.get(r.ticker) as Approval | undefined) ? { ...r, verdict: UNDER_REVIEW, upside: null, fair_value: null, confidence: null } : r);
    };
    const body = req.method === "POST" ? await req.json() : {};

    // Serve from cache when hot.
    const key = cacheKey(body ?? {});
    const hit = RESPONSE_CACHE.get(key);
    if (hit && Date.now() - hit.t < CACHE_TTL_MS) {
      return new Response(hit.body, {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=30, s-maxage=60",
          "X-Cache": "HIT",
        },
      });
    }

    // Verdict-only mode for the Markets tables: cached engine verdict + upside per ticker, nothing else.
    if (body?.verdicts_only === true) {
      const { data: vals0, error: valError } = await service.from("valuations").select("ticker,as_of,verdict:result->verdict->>label,upside:result->upside,fair_value:result->fair_value,price:result->price->value,review_required:result->review->required").eq("result->>listed_peers_version","1");
      if (valError) throw valError;
      const vals = await gateReviews(vals0 ?? []);
      const map = Object.fromEntries((vals ?? []).filter((v: any) => v.verdict && v.verdict !== "Insufficient data").map((v: any) => [v.ticker, { verdict: v.verdict, upside: typeof v.upside === "number" ? v.upside : null, fair_value: typeof v.fair_value === "number" ? v.fair_value : null, price: typeof v.price === "number" ? v.price : null, as_of: v.as_of }]));
      return new Response(JSON.stringify({ success: true, valuations: map }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const q = (body.q ?? "").toString().trim();
    const sector = (body.sector ?? "").toString().trim();
    const assetType = (body.assetType ?? "").toString().trim(); // stock | etf
    const minMarketCap = typeof body.minMarketCap === "number" ? body.minMarketCap : null;
    const maxPE = typeof body.maxPE === "number" ? body.maxPE : null;
    const minPrice = typeof body.minPrice === "number" ? body.minPrice : null;
    const maxPrice = typeof body.maxPrice === "number" ? body.maxPrice : null;
    const minChange = typeof body.minChange === "number" ? body.minChange : null;
    const maxChange = typeof body.maxChange === "number" ? body.maxChange : null;
    const minDivYield = typeof body.minDivYield === "number" ? body.minDivYield : null;
    const verdict = VERDICT_PARAM[(body.verdict ?? "").toString()] ?? null;
    const sortUpside = body.sort === "upside";
    const sort = SORT_MAP[body.sort as string] ?? "market_cap";
    const dir = body.dir === "asc" ? "asc" : "desc";
    const page = Math.max(1, parseInt(String(body.page ?? 1), 10));
    const pageSize = Math.min(200, Math.max(10, parseInt(String(body.pageSize ?? 50), 10)));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase.from("screener_view").select("*", { count: "exact" });

    // v3 exclusion rules:
    //  - must have a technical score (ETFs are scored on tech only; stocks
    //    will also carry a fundamental score, but requiring both drops
    //    every ETF from the results)
    //  - price present
    //  - average daily volume >= 500,000
    query = query
      .not("technical_score", "is", null)
      .not("price", "is", null)
      .gte("avg_volume", 500000);


    if (q) {
      const like = `%${q}%`;
      query = query.or(`symbol.ilike.${like},name.ilike.${like}`);
    }
    if (sector) query = query.eq("sector", sector);
    if (assetType) query = query.eq("asset_type", assetType);
    if (minMarketCap != null) query = query.gte("market_cap", minMarketCap);
    if (maxPE != null) query = query.lte("pe_ratio", maxPE).gt("pe_ratio", 0);
    if (minPrice != null) query = query.gte("price", minPrice);
    if (maxPrice != null) query = query.lte("price", maxPrice);
    if (minChange != null) query = query.gte("change_pct", minChange);
    if (maxChange != null) query = query.lte("change_pct", maxChange);
    if (minDivYield != null) query = query.gte("dividend_yield", minDivYield);
    let { data: vals, error: valError } = await service.from("valuations")
      .select("ticker,as_of,verdict:result->verdict->>label,upside:result->upside,confidence:result->confidence->>level,fair_value:result->fair_value,review_required:result->review->required").eq("result->>listed_peers_version","1");
    if (valError) throw valError;
    vals = await gateReviews(vals ?? []);
    const valuations = new Map<string, ValuationSummary>((vals ?? []).map((v: any) => [v.ticker, { verdict: v.verdict, upside: typeof v.upside === "number" ? v.upside : null,
      confidence: v.confidence, fair_value: typeof v.fair_value === "number" ? v.fair_value : null, as_of: v.as_of }]));
    const valued = [...valuations.entries()].filter(([, v]) => (!verdict || v.verdict === verdict) && (!sortUpside || v.upside != null));
    // Verdict filters and upside sorting only include tickers the engine has valued.
    if (verdict || sortUpside) {
      const syms = valued.flatMap(([t]) => [t, t.replace(/-/g, ".")]);
      query = query.eq("asset_type","stock").in("symbol", syms.length ? syms : ["__none__"]);
    }

    let rows: any[], total: number;
    if (sortUpside) {
      const { data, error } = await query.limit(1000);
      if (error) throw error;
      const sorted = (data ?? []).map((r: any) => ({ ...r, valuation: r.asset_type === "stock" ? valuations.get(norm(r.symbol)) ?? null : null }))
        .sort((x: any, y: any) => (dir === "asc" ? 1 : -1) * ((x.valuation?.upside ?? 0) - (y.valuation?.upside ?? 0)));
      total = sorted.length;
      rows = sorted.slice(from, to + 1);
    } else {
      query = query.order(sort, { ascending: dir === "asc", nullsFirst: false });
      if (sort !== "symbol") query = query.order("symbol", { ascending: true });
      const { data, error, count } = await query.range(from, to);
      if (error) throw error;
      rows = (data ?? []).map((r: any) => ({ ...r, valuation: r.asset_type === "stock" ? valuations.get(norm(r.symbol)) ?? null : null }));
      total = count ?? 0;
    }

    const payload = JSON.stringify({ success: true, rows, total, page, pageSize, valued_count: valuations.size });
    // Trim cache if it grows too large (simple LRU-ish: drop oldest).
    if (RESPONSE_CACHE.size >= CACHE_MAX) {
      const oldestKey = RESPONSE_CACHE.keys().next().value;
      if (oldestKey) RESPONSE_CACHE.delete(oldestKey);
    }
    RESPONSE_CACHE.set(key, { t: Date.now(), body: payload });

    return new Response(payload, {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=30, s-maxage=60",
        "X-Cache": "MISS",
      },
    });
  } catch (err) {
    console.error("screener error", err);
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});