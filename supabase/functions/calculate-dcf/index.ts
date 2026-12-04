import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { assertStandardDcfSupported, calculateDcf, companyTypeWarnings, debtCostInput, historicalAssumptions, valueFromFcfs, valueSensitivity, DcfInputError, type DcfData } from "./math.ts";
import { createTreasuryLoader } from "./treasury-cache.ts";
import { boundedFetch, DataTimeoutError, TEMPORARY_DATA_MESSAGE } from "../_shared/bounded-fetch.ts";
import { resolvePeerComps, validatePeerTickers, type PeerQuote } from "./peers.ts";

const ManualInput = z.object({
  fcfs: z.array(z.number().finite()).length(5), wacc: z.number().finite(), g: z.number().finite(),
  exitMultiple: z.number().finite().positive(), ebitdaN: z.number().finite().positive(),
  bridge: z.object({ excessCash: z.number().finite(), investments: z.number().finite(), debt: z.number().finite(),
    preferred: z.number().finite(), nci: z.number().finite(), otherClaims: z.number().finite() }).strict(),
  dilutedShares: z.number().finite(), price: z.number().finite(),
}).strict();
const Schema = z.object({
  ticker: z.string().trim().min(1).max(15).regex(/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/).optional(),
  action: z.enum(["prepare", "calculate", "manual"]).default("calculate"),
  manual: ManualInput.optional(),
  beta: z.number().finite().optional(), cost_of_debt: z.number().finite().min(0).max(1).optional(),
  equity_risk_premium: z.number().finite().optional(), terminal_growth_rate: z.number().finite().optional(),
  revenue_growth_rate: z.number().finite().gt(-1).optional(), ebit_margin: z.number().finite().optional(),
  share_count_change: z.number().finite().gt(-1).optional(),
  exit_multiple: z.number().finite().positive().optional(),
  peer_tickers: z.array(z.string().trim().min(1).max(15).regex(/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/)).min(2).max(5).optional(),
}).strict();
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
let loadTreasury: ReturnType<typeof createTreasuryLoader> | undefined;
function treasuryYield() {
  if (!loadTreasury) {
    const url = Deno.env.get("SUPABASE_URL"), serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Treasury cache service is not configured.");
    const db = createClient(url, serviceKey, { auth: { persistSession: false }, global: { fetch: boundedFetch } });
    loadTreasury = createTreasuryLoader({
      async read() {
        const { data, error } = await db.from("treasury_yield_cache").select("rate,observation_date,source,refreshed_at").eq("id", "US10Y").maybeSingle();
        if (error) throw new Error("Unable to read the Treasury yield cache.");
        return data;
      },
      async write(value) {
        const { error } = await db.from("treasury_yield_cache").upsert({ id: "US10Y", ...value });
        if (error) throw new Error("Unable to persist the Treasury yield cache.");
      },
    }, boundedFetch);
  }
  return loadTreasury();
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Use POST with ticker and beta." }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply({ error: "Sign in to run a DCF." }, 401);
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) return reply({ error: "DCF service is not configured." }, 503);
  const client = createClient(url, key, { global: { headers: { Authorization: authorization }, fetch: boundedFetch } });
  const { data: claims, error: authError } = await client.auth.getClaims(authorization.slice(7));
  if (authError || !claims?.claims?.sub) return reply({ error: "Invalid or expired sign-in." }, 401);
  // Model internals are admin-only (server-side has_role check).
  const { data: isAdmin } = await client.rpc("has_role", { _user_id: claims.claims.sub, _role: "admin" });
  if (isAdmin !== true) return reply({ error: "The DCF model tools are available to admins only." }, 403);
  let body: unknown;
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON body." }, 400); }
  const parsed = Schema.safeParse(body);
  if (!parsed.success) return reply({ error: "Invalid DCF inputs: use a valid ticker, numeric beta and a Cost of Debt between 0 and 100%." }, 400);
  if (parsed.data.action === "manual") {
    if (!parsed.data.manual) return reply({ error: "Manual model inputs are required." }, 400);
    try {
      const valuation = valueFromFcfs(parsed.data.manual);
      return reply({ valuation, sensitivity: valueSensitivity(parsed.data.manual) });
    } catch (error) {
      if (error instanceof DcfInputError) return reply({ error: error.message, missing_fields: error.missing_fields }, 422);
      return reply({ error: "Manual valuation unavailable." }, 503);
    }
  }
  if (!parsed.data.ticker) return reply({ error: "A valid ticker is required." }, 400);
  if (parsed.data.action === "calculate" && parsed.data.beta === undefined) return reply({ error: "A numeric beta is required." }, 400);
  const ticker = parsed.data.ticker.toUpperCase().replace(/\./g, "-");
  let caughtCompanyType: unknown = null;
  let caughtTreasury: unknown = null;
  try {
    const peerTickers = parsed.data.peer_tickers ? validatePeerTickers(ticker, parsed.data.peer_tickers) : [];
    const { data: financials, error: financialError } = await client.functions.invoke("get-company-financials", { body: { ticker } });
    if (financialError) {
      const context = (financialError as { context?: Response }).context;
      const detail = context ? await context.json().catch(() => null) : null;
      return reply({ error: detail?.error ?? TEMPORARY_DATA_MESSAGE }, context?.status ?? 503);
    }
    const sic = financials.company_profile?.sic ?? null;
    const company_type = { sic, sic_description: financials.company_profile?.sic_description ?? null, warnings: companyTypeWarnings(sic) };
    caughtCompanyType = company_type;
    if (parsed.data.action === "calculate") assertStandardDcfSupported(sic);
    const treasuryStarted = Date.now();
    let treasury;
    try { treasury = await treasuryYield(); caughtTreasury = treasury; }
    finally { console.info(JSON.stringify({ ticker, stage: "treasury", duration_ms: Date.now() - treasuryStarted })); }
    const costOfDebtInput = debtCostInput(financials as DcfData, treasury.rate);
    if (parsed.data.action === "prepare") {
      // Beta anchors to the company's own data first, then its peer group —
      // never a flat 1.0. Suggestions prefill the input; the user still confirms.
      let beta_input: { suggested: number | null; source: string | null; peers_used?: number } = { suggested: null, source: null };
      try {
        const ownMetric = await client.functions.invoke("finnhub", { body: { action: "metrics", symbols: [ticker] } });
        if (ownMetric.error || ownMetric.data?.error === TEMPORARY_DATA_MESSAGE) throw new DataTimeoutError();
        const ownBeta = ownMetric.data?.data?.[0]?.beta;
        if (Number.isFinite(ownBeta) && ownBeta > 0) beta_input = { suggested: ownBeta, source: "company" };
        else {
          const peersResponse = await client.functions.invoke("finnhub", { body: { action: "peers", symbols: [ticker] } });
          if (peersResponse.error || peersResponse.data?.error === TEMPORARY_DATA_MESSAGE) throw new DataTimeoutError();
          const peerSymbols: string[] = peersResponse.data?.data?.[0]?.peers ?? [];
          if (peerSymbols.length) {
            const peerMetrics = await client.functions.invoke("finnhub", { body: { action: "metrics", symbols: peerSymbols.slice(0, 8) } });
            if (peerMetrics.error || peerMetrics.data?.error === TEMPORARY_DATA_MESSAGE) throw new DataTimeoutError();
            const betas = (peerMetrics.data?.data ?? []).map((row: { beta?: number | null }) => row.beta).filter((b: unknown) => Number.isFinite(b) && (b as number) > 0) as number[];
            if (betas.length) beta_input = { suggested: betas.reduce((sum, b) => sum + b, 0) / betas.length, source: "peer_average", peers_used: betas.length };
          }
        }
      } catch (betaError) { if (betaError instanceof DataTimeoutError) throw betaError; console.error("beta suggestion failed:", betaError); }
      // Historical prefills may be unavailable for companies with short or
      // irregular filings; the company-type warning must still reach the UI.
      let historical_assumptions: unknown = null, preparation_note: string | null = null;
      try { historical_assumptions = historicalAssumptions(financials as DcfData); }
      catch (note) { preparation_note = note instanceof Error ? note.message : "Historical assumptions unavailable."; }
      return reply({ ticker, company_name: financials.company_name, treasury, cost_of_debt_input: costOfDebtInput,
        historical_assumptions, preparation_note, beta_input, company_type, extraction_audit: financials.extraction_audit });
    }
    const beta = parsed.data.beta;
    if (beta === undefined) return reply({ error: "A numeric beta is required.", company_type }, 400);
    if (costOfDebtInput.required && parsed.data.cost_of_debt === undefined) return reply({ error: "Enter the estimated Cost of Debt before running DCF.", missing_fields: ["cost_of_debt"], treasury, cost_of_debt_input: costOfDebtInput, company_type }, 422);
    const quoteResponse = await client.functions.invoke("finnhub", { body: { action: "quotes", symbols: [ticker] } });
    const quote = quoteResponse.data?.data?.find((row: { symbol: string }) => row.symbol === ticker);
    if (quoteResponse.data?.error) return reply({ error: quoteResponse.data.error, company_type }, 503);
    if (quoteResponse.error) return reply({ error: TEMPORARY_DATA_MESSAGE, company_type }, 503);
    if (!Number.isFinite(quote?.c) || quote.c <= 0) return reply({ error: "No live market price is available from the existing quote source." }, 503);
    const peer_comps = await resolvePeerComps(peerTickers, async (peer) => {
      const response = await client.functions.invoke("get-company-financials", { body: { ticker: peer } });
      if (response.error) {
        const context = (response.error as { context?: Response }).context;
        const detail = context ? await context.json().catch(() => null) : null;
        throw new Error(detail?.error ?? TEMPORARY_DATA_MESSAGE);
      }
      if (!response.data || response.data.error) throw new Error(response.data?.error ?? "Peer extraction unavailable.");
      return response.data as DcfData;
    }, async (peer) => {
      const response = await client.functions.invoke("finnhub", { body: { action: "quotes", symbols: [peer] } });
      if (response.error || response.data?.error) throw new Error(response.data?.error ?? TEMPORARY_DATA_MESSAGE);
      const peerQuote = response.data?.data?.find((row: { symbol: string }) => row.symbol === peer);
      if (!peerQuote) throw new Error("Current Finnhub market quote unavailable.");
      return peerQuote as PeerQuote;
    });
    const result = calculateDcf(financials as DcfData, { ...parsed.data, beta, risk_free_rate: treasury.rate, current_price: quote.c, peer_exit_multiple: peer_comps.median });
    return reply({ ticker, company_name: financials.company_name, ...result, peer_comps, treasury, cost_of_debt_input: costOfDebtInput, company_type,
      warnings: [...company_type.warnings, ...result.warnings, ...peer_comps.dropped.map((peer) => `Peer ${peer.ticker} dropped: ${peer.reason}`), ...(treasury.cache.stale ? ["Treasury refresh temporarily unavailable — using the last successful yield; see its observation and refresh dates."] : []), ...(treasury.observation_stale ? [`Risk-free rate observation is ${treasury.business_days_old} business days old (as of ${treasury.date}).`] : [])],
      market_price_source: "Finnhub", market_price_as_of: quote.t ? new Date(quote.t * 1000).toISOString() : null,
      financial_inputs: { financials: financials.financials, history: financials.history, linked_financials: financials.linked_financials },
    });
  } catch (error) {
    if (error instanceof DcfInputError) return reply({ error: error.message, missing_fields: error.missing_fields, treasury: caughtTreasury ?? undefined, company_type: caughtCompanyType ?? undefined }, 422);
    return reply({ error: error instanceof DataTimeoutError ? TEMPORARY_DATA_MESSAGE : error instanceof Error ? error.message : "DCF unavailable." }, 503);
  }
});