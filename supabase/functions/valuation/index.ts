import { checkEstimateRoom, recentSubject, stripComparison, type Benchmark } from "../_shared/forecast-reuse.ts";
import { sessionSetupCost } from "../_shared/yahoo-session.ts";
import { listedPeers, peerSymbols } from "../_shared/listed-peers.ts";
import { freshSiteResult, SITE_TTL } from "../_shared/valuation/site-cache.ts";
import { outcomeWindow } from "../_shared/valuation/outcome.ts";
import { reusableRoster } from "../_shared/peer-roster.ts";
import { afterEvent, budgetGuard, BudgetWait, freshInput } from "../_shared/validation-budget.ts";
import { loadEstimates } from "../_shared/estimates.ts";
import { profileFor } from "../_shared/valuation/projected.ts";
import { materialSince } from "../_shared/valuation/events.ts";
import { MODEL_VERSION, TARGET_REVISION, type CompanyType } from "../_shared/valuation/config.ts";
import { curatedPeersFor } from "../_shared/valuation/curated-peers.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { toPublicValuation } from "../_shared/valuation/public.ts";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { boundedFetch, DataTimeoutError, TEMPORARY_DATA_MESSAGE } from "../_shared/bounded-fetch.ts";
import { createFinnhubClient, FinnhubRateLimitError } from "../_shared/finnhub-client.ts";
import { createTreasuryLoader, TREASURY_STALE_BUSINESS_DAYS } from "../_shared/dcf/treasury-cache.ts";
import type { DcfData, FinancialValue } from "../_shared/dcf/math.ts";
import { buildValuation, type PeerMetrics } from "../_shared/valuation/engine.ts";
import { classifyWithHysteresis, type YearRow } from "../_shared/valuation/classify.ts";
import { createDcfRunner, midCycleMargin } from "../_shared/valuation/dcf-runner.ts";
import { alignCloses, decisiveRawBeta, regressBeta, selectBeta, usableLeverage } from "../_shared/valuation/beta.ts";
import { ANALYST_TARGETS_UNAVAILABLE, BETA, ERP, PEERS, RELATIVE, REVIEW, SANITY } from "../_shared/valuation/config.ts";
import { seriesMedian, type SeriesPoint } from "../_shared/valuation/relative.ts";
import { parseDamodaranErp } from "../_shared/valuation/erp.ts";
import { companyPanelFull, isFinancialSic, selectPeers, type PeerCandidate } from "../_shared/valuation/peers.ts";
import { annualizedVolatility, isNum } from "../_shared/valuation/stats.ts";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FINNHUB = "https://finnhub.io/api/v1";
const KEY = Deno.env.get("FINNHUB_API_KEY") ?? "";
const Body = z.object({ ticker: z.string().trim().min(1).max(15).regex(/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/), refresh: z.boolean().optional(),
  peers: z.array(z.string().trim().min(1).max(15).regex(/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/)).min(1).max(12).optional() }).strict();
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Cached, rate-limit-aware Finnhub client (module scope, so warm isolates reuse peer data between requests).
const finnhubClient = createFinnhubClient({ key: KEY, base: FINNHUB, transport: boundedFetch });

const pool = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) => {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limit) out.push(...await Promise.all(items.slice(i, i + limit).map(fn)));
  return out;
};
const num = (v: unknown) => isNum(v) ? v : null;
const pos = (v: unknown) => isNum(v) && v > 0 ? v : null;
const pct = (v: unknown) => isNum(v) ? v / 100 : null;
const series = (annual: Record<string, unknown> | undefined, key: string): SeriesPoint[] =>
  (Array.isArray(annual?.[key]) ? annual![key] as { period?: unknown; v?: unknown }[] : []).flatMap(p => typeof p?.period === "string" && isNum(p.v) ? [{ period: p.period, v: p.v }] : []);

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Use POST with a ticker." }, 405);
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply({ error: "Sign in to view valuations." }, 401);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service || !KEY) return reply({ error: "Valuation service is not configured." }, 503);
  const client = createClient(url, anon, { global: { headers: { Authorization: authorization }, fetch: boundedFetch } });
  const worker = authorization === "Bearer " + service && req.headers.get("x-vantage-internal") === service;
  let isAdmin = worker;
  if (!worker) {
    const { data: claims, error: authError } = await client.auth.getClaims(authorization.slice(7));
    if (authError || !claims?.claims?.sub) return reply({ error: "Invalid or expired sign-in." }, 401);
    const internal = req.headers.get("x-vantage-internal") === service;
    const { data: adminRole } = internal ? { data: true } : await client.rpc("has_role", { _user_id: claims.claims.sub, _role: "admin" });
    isAdmin = adminRole === true;
  }
  let body: unknown;
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON body." }, 400); }
  const parsed = Body.safeParse(body);
  if (!parsed.success) return reply({ error: "Send a valid ticker, for example AAPL.", fields: parsed.error.flatten().fieldErrors }, 400);
  if (!isAdmin && (parsed.data.refresh || parsed.data.peers)) return reply({ error: "Only admins can refresh valuations or override peers." }, 403);
  const db0 = createClient(url, service, { auth: { persistSession: false }, global: { fetch: boundedFetch } });
  // Needs-review state is applied at reply time so an admin approval takes effect without recomputing.
  const shape = async (r: Record<string, unknown>) => {
    const review = (r.review ?? null) as { required?: boolean } | null;
    let status: "not_required" | "pending" | "approved" = "not_required";
    let row: Record<string, unknown> | null = null;
    if (review?.required) {
      ({ data: row } = await db0.from("valuation_reviews").select("status,approved_fair_value,approved_at,flagged_at").eq("ticker", r.ticker as string).maybeSingle());
      const fv = r.fair_value as number | null, ok = row?.status === "approved" && isNum(row?.approved_fair_value) && isNum(fv) && Math.abs(fv / (row!.approved_fair_value as number) - 1) <= REVIEW.approval_tolerance;
      status = ok ? "approved" : "pending";
    }
    const withReview = { ...r, review: review ? { ...review, status, approved_at: row?.approved_at ?? null } : null };
    return isAdmin ? withReview : toPublicValuation(withReview);
  };
  const ticker = parsed.data.ticker.toUpperCase().replace(/\./g, "-");
  const db = db0;
  const startedAt = new Date().toISOString();
  const scheduled = worker && req.headers.get("x-validation-run") === "scheduled";
  const reserve = budgetGuard(async provider => {
    const { data, error } = await db.rpc("claim_validation_call",{provider});
    return !error && data === true;
  });
  const market = scheduled ? createFinnhubClient({
    key: KEY, base: FINNHUB, maxRetries: 0,
    transport: async (input,init) => {
      await reserve("market");
      return boundedFetch(input,init);
    },
  }) : finnhubClient;
  const finnhub = (path: string) => market.get(path);
  const listingSymbol=scheduled ? parsed.data.ticker.toUpperCase() : ticker.replace("-", ".");
  const normalRead = !scheduled && !parsed.data.refresh && !parsed.data.peers;
  const [consensusRow, eventRow, cachedRow, listingRow] = await Promise.all([
    db.from("target_consensus").select("mean,low,high,analysts,fetched_at")
      .eq("symbol",listingSymbol).gte("fetched_at", new Date(Date.now()-48*3600000).toISOString()).maybeSingle(),
    db.from("validation_inputs").select("invalidated_at").eq("ticker",ticker).maybeSingle(),
    normalRead ? db.from("valuations").select("as_of,inputs_hash,result").eq("ticker",ticker).maybeSingle() : null,
    db.from("securities_universe").select("asset_type,is_active").in("symbol",[ticker,ticker.replace(/-/g,".")]),
  ]);
  if (listingRow.error) return reply({error:"Could not verify this listing. Please retry."},503);
  if (!listingRow.data?.some(row=>row.is_active && row.asset_type==="stock"))
    return reply({error:"Company valuations are only available for active stock listings."},422);
  let consensus = consensusRow.data;
  const invalidatedAt = eventRow.data?.invalidated_at ?? null;

  try {
    const cached = cachedRow?.data;
    if (normalRead && !consensusRow.error && !eventRow.error && cached && cached.result?.listed_peers_version === 1 &&
        Date.parse(cached.as_of) === Date.parse(cached.result?.as_of) &&
        freshSiteResult(cached.result,ticker,Date.now(),consensus?.fetched_at ?? null,invalidatedAt)) {
      return reply(await shape({ ...cached.result, cache: { hit:true, as_of:cached.as_of,
        inputs_hash:cached.inputs_hash, newsStatus:"cooldown" } }));
    }
    const loadFinancials = async (symbol: string) => {
      const { data, error } = await client.functions.invoke("get-company-financials", { body: { ticker: symbol }, headers: { "x-vantage-internal": service } });
      if (error) {
        const context = (error as { context?: Response }).context;
        const detail = context ? await context.json().catch(() => null) : null;
        throw Object.assign(new Error(detail?.error ?? TEMPORARY_DATA_MESSAGE), { status: context?.status ?? 503 });
      }
      return data;
    };
    const [financials, quoteRes] = await Promise.all([loadFinancials(ticker), finnhub(`quote?symbol=${ticker}`)]);
    const price = pos(quoteRes.data?.c);
    if (!price) return reply({ error: "No live market price is available from the existing quote source." }, 503);
    const priceAsOf = isNum(quoteRes.data?.t) ? new Date(quoteRes.data.t * 1000).toISOString() : null;
    const latestFiling = financials.history?.revenue?.[0]?.accession_number ?? financials.extraction_audit?.annual_period?.accession_number ?? null;
    // Prices refresh the cache when they move ≥ 0.5% (log bucket); filings when the latest 10-K changes; otherwise daily.
    const priceBucket = Math.round(Math.log(price) / Math.log(1.005));
    const makeHash = () => sha256(JSON.stringify({ listedPeers: 1, v: MODEL_VERSION, revision: TARGET_REVISION, ticker, invalidatedAt, eventLookupFailed: !!eventRow.error, consensus: consensus?.fetched_at ?? null, latestFiling, priceBucket, peers: parsed.data.peers?.map(s => s.toUpperCase()) ?? null }));
    let inputs_hash = await makeHash();
    let eventTime: number | null = null;
    if (normalRead && !eventRow.error && !consensusRow.error) {
      if (cached && cached.inputs_hash === inputs_hash && cached.result?.ticker===ticker &&
          afterEvent(cached.result?.calculation_started_at ?? null,invalidatedAt) &&
          Date.parse(cached.as_of)<=Date.now() && Date.now() - Date.parse(cached.as_of) < CACHE_TTL_MS) {
        const since = Date.parse(cached.as_of), now = Date.now();
        let newsStatus = "cooldown";
        if (now - since >= SITE_TTL) {
          const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
          try {
            const news = await finnhub("company-news?symbol=" + encodeURIComponent(ticker) + "&from=" + day(since) + "&to=" + day(now));
            newsStatus = Array.isArray(news.data) ? "checked" : "unavailable";
            eventTime = materialSince(news.data, ticker, since, now);
          } catch (error) {
            if (error instanceof DataTimeoutError) throw error;
            newsStatus = "unavailable";
            console.warn("Valuation news check unavailable", ticker);
          }
        }
        if (eventTime === null) return reply(await shape({ ...cached.result, cache: { hit: true, as_of: cached.as_of, inputs_hash, newsStatus } }));
      }
    }

    const sic: number | null = financials.company_profile?.sic ?? null;
    const vh = financials.valuation_history ?? {};
    const byEnd = (field: string) => new Map<string, FinancialValue>((vh[field] ?? []).map((row: FinancialValue) => [row.period.end, row]));
    const ebitMap = byEnd("operating_income"), ocfMap = byEnd("operating_cash_flow"), capexMap = byEnd("capex");
    const years: YearRow[] = (vh.revenue ?? []).map((rev: FinancialValue) => {
      const ocf = ocfMap.get(rev.period.end), capex = capexMap.get(rev.period.end);
      return { fiscal_year: rev.fiscal_year, period_end: rev.period.end, revenue: rev.value, ebit: ebitMap.get(rev.period.end)?.value ?? null,
        fcf: ocf && capex ? ocf.value - capex.value : ocf && sic !== null && sic >= 6000 && sic <= 6799 ? ocf.value : null };
    });
    // Hysteresis: the stored classification only changes when the new rule holds in two consecutive annual results.
    const { data: classState } = await db.from("classification_state").select("type,period_end").eq("ticker", ticker).maybeSingle();
    const previous_classification = (classState?.type ?? null) as CompanyType | null;
    const type = classifyWithHysteresis(sic, years, previous_classification).type;

    // Target market metrics, analyst data, peers, volatility and Treasury in parallel.
    let archivePrices: ReturnType<typeof outcomeWindow> = null;
    const yahooChart = async () => {
      if (scheduled) await reserve("chart");
      // Include enough split history to settle delayed anniversaries.
      const end = Math.floor(Date.now()/1000);
      const span = scheduled ? `period1=${end-400*86400}&period2=${end}&events=splits` : "range=1y";
      const r = await boundedFetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&${span}`, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!r.ok) { await r.body?.cancel(); if (scheduled && r.status===429) throw new FinnhubRateLimitError(); return null; }
      const j = await r.json();
      const chart = j?.chart?.result?.[0];
      if (scheduled) archivePrices = outcomeWindow(chart, ticker, Date.now());
      const closes = (chart?.indicators?.quote?.[0]?.close ?? []).filter((v:unknown,i:number) =>
        isNum(v) && (!scheduled || chart.timestamp?.[i] >= end-365*86400));
      return closes.length > 30 ? annualizedVolatility(closes) : null;
    };
    // Monthly closes for the raw beta regression (5y monthly vs S&P 500).
    const monthly = async (symbol: string): Promise<{t:number;c:number}[] | null> => {
      if (scheduled && symbol!==ticker) {
        const cached = cachedInputs.get(symbol);
        if (Array.isArray(cached?.monthly) && freshInput(cached.monthly_at,Date.now(),cached.invalidated_at)) return cached.monthly;
      }
      if (scheduled) await reserve("chart");
      const r = await boundedFetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${BETA.interval}&range=${BETA.lookback_years}y`, { headers: { "User-Agent": "Mozilla/5.0" } });
      if (!r.ok) { await r.body?.cancel(); if (scheduled && r.status===429) throw new FinnhubRateLimitError(); return null; }
      const res = (await r.json())?.chart?.result?.[0];
      const ts: number[] = res?.timestamp ?? [], c = res?.indicators?.adjclose?.[0]?.adjclose ?? res?.indicators?.quote?.[0]?.close ?? [];
      const series = ts.map((t, i) => ({ t, c: c[i] })).filter(p => isNum(p.c));
      if (scheduled && series.length) await db.from("validation_inputs").upsert({
        ticker:symbol,monthly:series,monthly_at:startedAt,
      });
      return series;
    };
    const soft = <T,>(p: Promise<T>) => p.catch(e => { if (e instanceof DataTimeoutError || e instanceof BudgetWait || e instanceof FinnhubRateLimitError) throw e; return null; });

    const betaFor = async (symbol: string) => {
      const [s, mk] = await Promise.all([soft(monthly(symbol)), marketMonthlyP]);
      if (!s || !mk) return null;
      const a = alignCloses(s.slice(0, -1), mk.slice(0, -1)); // drop the partial current month
      return regressBeta(a.stock, a.market);
    };
    const treasuryLoader = createTreasuryLoader({
      async read() { const { data, error } = await db.from("treasury_yield_cache").select("rate,observation_date,source,refreshed_at").eq("id", "US10Y").maybeSingle(); if (error) throw new Error("Unable to read the Treasury yield cache."); return data; },
      async write(value) { const { error } = await db.from("treasury_yield_cache").upsert({ id: "US10Y", ...value }); if (error) throw new Error("Unable to persist the Treasury yield cache."); },
    }, boundedFetch);
    // Market-implied ERP (Damodaran monthly, S&P 500), cached service-side; flat fallback with a warning.
    const loadErp = async () => {
      const { data: c } = await db.from("erp_cache").select("rate,as_of,source,refreshed_at").eq("id", "US").maybeSingle();
      const fresh = c && Date.now() - Date.parse(c.refreshed_at) < ERP.refresh_days * 864e5;
      if (fresh) return { rate: Number(c.rate), as_of: c.as_of as string, source: c.source as string, fallback: false, stale_cache: false };
      try {
        const r = await boundedFetch("https://pages.stern.nyu.edu/~adamodar/New_Home_Page/home.htm", { headers: { "User-Agent": "Mozilla/5.0 (Vantage valuation engine)" } });
        const parsedErp = r.ok ? parseDamodaranErp(await r.text()) : (await r.body?.cancel(), null);
        if (parsedErp) {
          await db.from("erp_cache").upsert({ id: "US", rate: parsedErp.rate, as_of: parsedErp.as_of, source: ERP.source, refreshed_at: new Date().toISOString() });
          return { ...parsedErp, source: ERP.source, fallback: false, stale_cache: false };
        }
      } catch (e) { if (!(e instanceof DataTimeoutError)) console.error("ERP refresh failed", (e as Error).message); }
      if (c) return { rate: Number(c.rate), as_of: c.as_of as string, source: c.source as string, fallback: false, stale_cache: true };
      return null;
    };
    const [metricRes, recRes, volatility, treasury, erpLoaded] = await Promise.all([
      finnhub(`stock/metric?symbol=${ticker}&metric=all`), finnhub(`stock/recommendation?symbol=${ticker}`),
      yahooChart().catch(e => { if (e instanceof DataTimeoutError || e instanceof BudgetWait || e instanceof FinnhubRateLimitError) throw e; return null; }),
      treasuryLoader().catch(e => { if (e instanceof DataTimeoutError || e instanceof BudgetWait || e instanceof FinnhubRateLimitError) throw e; return null; }),
      loadErp().catch(() => null),
    ]);
    const erp = erpLoaded ?? { rate: ERP.fallback, as_of: null, source: "Flat fallback (implied ERP unavailable)", fallback: true, stale_cache: false };
    const m = metricRes.data?.metric ?? {};
    const targetCap = isNum(m.marketCapitalization) ? m.marketCapitalization * 1e6 : null;
    const warnings: string[] = [];
    if (erp.fallback) warnings.push(`Market-implied equity risk premium unavailable — using the ${(ERP.fallback * 100).toFixed(1)}% fallback.`);
    else if (erp.stale_cache || (erp.as_of && Date.now() - Date.parse(erp.as_of) > ERP.stale_days * 864e5)) warnings.push(`Implied equity risk premium refresh failed or is old — using ${(erp.rate * 100).toFixed(2)}% as of ${erp.as_of}.`);

    // Peers: user override, else Finnhub company-specific peers first, then the
    // industry grouping; screened by size band (and gross margin for mega caps).
    const targetGrossMargin = isNum(m.grossMarginTTM) ? m.grossMarginTTM / 100 : isNum(m.grossMarginAnnual) ? m.grossMarginAnnual / 100 : null;
    const override = parsed.data.peers?.map(s => s.toUpperCase().replace(/\./g, "-"));
    const clean = (list: unknown) => [...new Set((Array.isArray(list) ? list : []).filter((s): s is string => typeof s === "string" && s !== ticker))];
    // Curated peer sets apply right after a user override and before automated screens.
    // Table row first (ops can override without a deploy), then the reviewed list in code.
    const { data: tableRow } = override ? { data: null } : await db.from("peer_sets").select("peers,rationale,updated_at").eq("ticker", ticker).maybeSingle();
    const curated = override ? null : tableRow?.peers?.length ? tableRow : curatedPeersFor(ticker);
    const curatedList = curated?.peers?.length ? clean(curated.peers.map((s: string) => s.toUpperCase().replace(/\./g, "-"))) : null;
    const fixedList = override ?? curatedList;
    const financialTarget = isFinancialSic(sic);
    const megaCap = isNum(targetCap) && targetCap > PEERS.mega_cap_threshold;
    const sectorScreen = megaCap && !financialTarget && isNum(sic);
    const priority = scheduled && req.headers.get("x-material-refresh")==="1";
    const prior = scheduled && !fixedList && !priority
      ? (await db.from("validation_inputs").select("roster,roster_at,invalidated_at").eq("ticker",ticker).maybeSingle()).data : null;
    const priorRoster: unknown = prior?.roster;
    let companyList: string[], industryList: string[], sectorList: string[];
    if (fixedList) {
      companyList=fixedList;
      industryList=[];
      sectorList=[];
    } else if (afterEvent(prior?.roster_at,prior?.invalidated_at) && reusableRoster(priorRoster,prior?.roster_at,Date.now(),sic,sectorScreen,priority)) {
      companyList=priorRoster.company;
      industryList=priorRoster.industry;
      sectorList=priorRoster.sector;
    } else {
      const loadGroup = (suffix:string)=>finnhub(`stock/peers?symbol=${ticker}${suffix}`);
      const [company,industry,sector]=await Promise.all([
        loadGroup(""),loadGroup("&grouping=industry"),sectorScreen?loadGroup("&grouping=sector"):null,
      ]);
      companyList=clean(company.data);
      industryList=clean(industry.data).filter(s=>!companyList.includes(s));
      sectorList=clean(sector?.data).filter(s=>!companyList.includes(s)&&!industryList.includes(s));
      const roster={sic,sectorScreen,company:companyList.slice(0,10),industry:industryList.slice(0,6),sector:sectorList.slice(0,10)};
      const at=startedAt;
      if (scheduled && !company.forbidden && !industry.forbidden && !sector?.forbidden &&
          reusableRoster(roster,at,Date.now(),sic,sectorScreen,false)) {
        await db.from("validation_inputs").upsert({ticker,roster,roster_at:at});
      }
    }
    const groups = peerSymbols(ticker,[companyList.slice(0,10),industryList.slice(0,6),sectorList.slice(0,10)]);
    const aliases = [...new Set(groups.flat().flatMap(s=>[s,s.replace(/-/g,".")]))];
    if (aliases.length) {
      const registry = await db.from("securities_universe").select("symbol,asset_type,is_active").in("symbol",aliases);
      if (registry.error) return reply({error:"Could not verify peer listings. Please retry."},503);
      [companyList,industryList,sectorList] = listedPeers(groups,registry.data);
    } else {
      [companyList,industryList,sectorList] = groups;
    }
    const symbols = [...companyList,...industryList,...sectorList];
    const snapshots = scheduled && symbols.length
      ? (await db.from("validation_inputs").select("*").in("ticker",[ticker,...symbols,BETA.market_index])).data ?? [] : [];
    const cachedInputs = new Map(snapshots.map(row=>[row.ticker as string,row] as const));
    const observed = startedAt;
    const peerData = (symbol:string, source:PeerCandidate["source"], data:typeof metricRes.data):PeerCandidate => {
        const pm = data?.metric ?? {};
        return { ticker: symbol, source, market_cap: isNum(pm.marketCapitalization) ? pm.marketCapitalization * 1e6 : null,
          gross_margin: isNum(pm.grossMarginTTM) ? pm.grossMarginTTM / 100 : isNum(pm.grossMarginAnnual) ? pm.grossMarginAnnual / 100 : null,
          pe_ttm: num(pm.peTTM), forward_pe: num(pm.forwardPE), pb: num(pm.pb ?? pm.pbQuarterly), ev_ebitda: num(pm.evEbitdaTTM), ev_sales: num(pm.evRevenueTTM), p_ffo: null, p_fcf: num(pm.pfcfShareTTM), enterprise_value: isNum(pm.enterpriseValue) ? pm.enterpriseValue * 1e6 : null,
          revenue_growth: pct(pm.revenueGrowthTTMYoy), ebit_margin: pct(pm.operatingMarginTTM),
          ev_ebitda_mid: seriesMedian(series(data?.series?.annual, "evEbitda"), RELATIVE.cyclical_history_years, SANITY.multiple_ranges.ev_ebitda),
          pe_mid: seriesMedian(series(data?.series?.annual, "pe"), RELATIVE.cyclical_history_years, SANITY.multiple_ranges.pe_ttm),
          finnhub_beta: num(pm.beta), debt_to_equity_market: isNum(pm["totalDebt/totalEquityAnnual"]) && pos(pm.pb) ? pm["totalDebt/totalEquityAnnual"] / pm.pb : null };
    };
    const loadPeer = (source: PeerCandidate["source"]) => async (symbol: string): Promise<PeerCandidate | null> => {
      try {
        const cached = cachedInputs.get(symbol);
        if (cached?.peer && freshInput(cached.peer_at,Date.now(),cached.invalidated_at)) return {...cached.peer,ticker:symbol,source};
        const r = await finnhub(`stock/metric?symbol=${symbol}&metric=all`);
        const peer = peerData(symbol,source,r.data);
        if (scheduled && r.data?.metric && Object.keys(r.data.metric).length)
          await db.from("validation_inputs").upsert({ticker:symbol,peer,peer_at:observed});
        return peer;
      } catch (e) { if (e instanceof BudgetWait || e instanceof DataTimeoutError || (scheduled && e instanceof FinnhubRateLimitError)) throw e; peerLoadFailures.push(`${symbol} (${(e as Error).message})`); return null; }
    };
    const peerLoadFailures: string[] = [];
    const screenTarget = { ticker, market_cap: targetCap, gross_margin: targetGrossMargin, sic };
    const present = (p: PeerCandidate | null): p is PeerCandidate => p !== null;
    const candidates = (await pool(companyList.slice(0, 10), 6,
      loadPeer(override ? "override" : curatedList ? "curated" : "company"))).filter(present);
    const skipFallback = scheduled && !fixedList && companyPanelFull(screenTarget, candidates);
    if (!skipFallback) {
      candidates.push(...(await pool(industryList.slice(0, 6), 6, loadPeer("industry"))).filter(present));
      candidates.push(...(await pool(sectorList.slice(0, 10), 6, loadPeer("sector"))).filter(present));
    }
    // Financial targets need each peer's SEC SIC code; look it up only for candidates inside the size band, two at a time.
    // Sector-wide candidates of non-financial mega caps need SIC too (major-group screen).
    if ((financialTarget || sectorList.length) && !fixedList && isNum(targetCap)) {
      const band = targetCap > PEERS.mega_cap_threshold ? PEERS.mega_cap_size_band : PEERS.size_band;
      const inBand = candidates.filter(c => (financialTarget || c.source === "sector") && isNum(c.market_cap) && c.market_cap >= targetCap * band[0] && c.market_cap <= targetCap * band[1]);
      await pool(inBand, 2, async (c) => {
        try { const f = await loadFinancials(c.ticker); c.sic = f?.company_profile?.sic ?? null; }
        catch (e) { c.sic = null; peerLoadFailures.push(`${c.ticker} SIC (${(e as Error).message})`); }
      });
    }
    const selection = selectPeers(screenTarget, candidates,
      override ? "override" : curatedList ? "curated" : "screen", curated?.rationale);
    if (skipFallback && (industryList.length || sectorList.length))
      selection.notes.push("Company peers filled all slots. Broader lists did not require metric lookups.");
    let peers: PeerMetrics[] = selection.peers;
    const benchmark: { value?: Benchmark; stamp?:string } = {};
    const prepareForecasts = async () => {
      if (!profileFor(type,sic) || peers.length<PEERS.min_multiples) return async () => [];
      const names = [ticker,...peers.map(p=>p.ticker)];
      if (!scheduled) return () => loadEstimates(names).catch(()=>[]);
      const reusable = names.slice(1).flatMap(name=>{
        const row=cachedInputs.get(name);
        return row?.forecast?.ticker===name && freshInput(row.forecast_at,Date.now(),row.invalidated_at) ? [stripComparison(row.forecast)] : [];
      });
      const recent=recentSubject(cachedInputs.get(ticker),ticker,price,Date.now(),invalidatedAt,
        priority || !!eventRow.error || !!consensusRow.error || !!override);
      if(recent){
        reusable.push(recent.forecast);
        benchmark.stamp=recent.stamp;
        benchmark.value=recent.benchmark ?? undefined;
      }
      const missing=names.filter(name=>!reusable.some(f=>f.ticker===name));
      if(!missing.length) return async () => reusable;
      const room=await db.from("validation_calls").select("feed",{head:true,count:"exact"})
        .eq("feed","estimates").gt("requested",new Date(Date.now()-61000).toISOString());
      checkEstimateRoom(room.error ? null : room.count,missing.length,sessionSetupCost());
      return async () => {
        const comparisons=new Map<string,Benchmark>();
        const fetched=await loadEstimates(missing,()=>reserve("estimates"),(symbol,value)=>{
          comparisons.set(symbol,value);
          if(symbol===ticker) benchmark.value=value;
        });
        if (fetched.length) await db.from("validation_inputs").upsert(fetched.map(forecast=>({
          ticker:forecast.ticker,forecast:{...forecast,comparison:{
            ticker:forecast.ticker,value:comparisons.get(forecast.ticker)??null,
          }},forecast_at:observed,
        })));
        return [...fetched,...reusable];
      };
    };
    if (scheduled && Object.keys(m).length)
      await db.from("validation_inputs").upsert({ticker,peer:peerData(ticker,"company",metricRes.data),peer_at:observed});
    const getForecasts = await prepareForecasts();
    const forecasts = getForecasts().then(data=>({data,error:null}),error=>({data:[],error}));
    const peer_notes: string[] = [override ? "Peer source: user override." : curatedList ? `Peer source: curated peer set — ${curated!.rationale}.` : `Peer source: Finnhub company peers (${companyList.join(", ") || "none"}), then industry peers (${industryList.join(", ") || "none"})${megaCap ? `, then sector peers (${sectorList.slice(0, 10).join(", ") || "none"})` : ""}.`, ...selection.notes,
      ...(peerLoadFailures.length ? [`Peer metrics unavailable for: ${peerLoadFailures.join(", ")}.`] : [])];
    const peer_selection = { override: Boolean(override), source: override ? "user override" : curatedList ? "curated peer set" : "automated screen",
      curated: curatedList ? { peers: curatedList, rationale: curated!.rationale, updated_at: curated!.updated_at } : null, mega_cap: selection.mega_cap, size_band: selection.size_band,
      target_market_cap: targetCap, target_gross_margin: targetGrossMargin, min_peers_after_outliers: PEERS.min_multiples,
      list: selection.peers.map(p => ({ ticker: p.ticker, source: p.source, market_cap: p.market_cap, gross_margin: p.gross_margin,
        pe_ttm: p.pe_ttm ?? null, forward_pe: p.forward_pe ?? null, ev_ebitda: p.ev_ebitda ?? null,
        enterprise_value: p.enterprise_value ?? null, ebitda_implied: isNum(p.enterprise_value) && pos(p.ev_ebitda) ? p.enterprise_value / (p.ev_ebitda as number) : null, ev_sales: p.ev_sales ?? null, pb: p.pb ?? null })),
      screened: selection.decisions };

    const latest = (field: string) => (vh[field] ?? [])[0] as FinancialValue | undefined;
    const latestRev = latest("revenue");
    const aligned = (row: FinancialValue | undefined) => row && latestRev && row.period.end === latestRev.period.end ? row.value : null;
    const shares = financials.financials?.diluted_shares?.period?.end === latestRev?.period.end ? num(financials.financials?.diluted_shares?.value) : null;
    const ffo = (data: { valuation_history?: Record<string, FinancialValue[]>; financials?: Record<string, FinancialValue | null> }) => {
      const h = data.valuation_history ?? {}, end = h.revenue?.[0]?.period.end ?? h.net_income?.[0]?.period.end;
      const at = (f: string) => (h[f] ?? []).find(r => r.period.end === end)?.value;
      const ni = at("net_income"), da = at("depreciation_amortization"), gains = at("real_estate_sale_gains") ?? 0;
      const sh = data.financials?.diluted_shares?.value;
      return isNum(ni) && isNum(da) && isNum(sh) && sh > 0 ? { ffo: ni + da - gains, shares: sh } : null;
    };
    if (type === "reit") {
      // P/FFO needs audited FFO for each peer (Finnhub has no FFO).
      const reitPeers = await pool(peers.slice(0, 6), 3, async (p) => {
        try {
          const [f, q] = await Promise.all([loadFinancials(p.ticker), finnhub(`quote?symbol=${p.ticker}`)]);
          const x = ffo(f), c = pos(q.data?.c);
          if (x && c && x.ffo > 0) p.p_ffo = c * x.shares / x.ffo; else peer_notes.push(`Peer ${p.ticker}: FFO or price unavailable for P/FFO.`);
        } catch (e) { if (e instanceof BudgetWait || e instanceof DataTimeoutError || (scheduled && e instanceof FinnhubRateLimitError)) throw e; peer_notes.push(`Peer ${p.ticker}: ${(e as Error).message}`); }
        return p;
      });
      peers = reitPeers;
    }

    const bridge = financials.equity_bridge;
    const bv = (row: FinancialValue | null | undefined) => row && isNum(row.value) ? row.value : null;
    const parts = bridge ? { debt: bv(bridge.debt), preferred: bv(bridge.preferred), nci: bv(bridge.nci), excess_cash: bv(bridge.excess_cash), investments: bv(bridge.investments) } : null;
    const net_claims = parts && Object.values(parts).every(v => v !== null)
      ? (parts.debt as number) + (parts.preferred as number) + (parts.nci as number) - (parts.excess_cash as number) - (parts.investments as number) : null;
    const margins = years.slice(0, 5).filter(y => isNum(y.ebit) && isNum(y.revenue) && (y.revenue as number) > 0).map(y => (y.ebit as number) / (y.revenue as number));
    const midMargin = midCycleMargin(margins);
    const niMap = byEnd("net_income");
    const netMargins = years.slice(0, 5).flatMap(y => { const ni = niMap.get(y.period_end)?.value; return isNum(ni) && isNum(y.revenue) && (y.revenue as number) > 0 ? [ni / (y.revenue as number)] : []; });
    const midNetMargin = netMargins.length >= 3 ? midCycleMargin(netMargins) : null;
    const latestDa = aligned(latest("depreciation_amortization"));
    const ev = isNum(m.enterpriseValue) ? m.enterpriseValue * 1e6 : null;
    const reitFfo = type === "reit" ? ffo(financials) : null;
    const target = {
      fcf_per_share_ttm: pos(m.pfcfShareTTM) ? price / m.pfcfShareTTM : null,
      eps_ttm: num(m.epsTTM), forward_eps: pos(m.forwardPE) ? price / m.forwardPE : null,
      bvps: num(m.bookValuePerShareQuarterly ?? m.bookValuePerShareAnnual),
      ebitda_ttm: ev && pos(m.evEbitdaTTM) ? ev / m.evEbitdaTTM : null, sales_ttm: ev && pos(m.evRevenueTTM) ? ev / m.evRevenueTTM : null,
      ffo_per_share: reitFfo ? reitFfo.ffo / reitFfo.shares : null,
      mid_cycle_ebitda: isNum(midMargin) && latestRev && isNum(latestDa) ? midMargin * latestRev.value + latestDa : null,
      mid_cycle_eps: isNum(midNetMargin) && latestRev && isNum(shares) && shares > 0 ? midNetMargin * latestRev.value / shares : null,
      revenue_growth: pct(m.revenueGrowthTTMYoy), ebit_margin: pct(m.operatingMarginTTM),
    };
    // Own fiscal-year multiples (Finnhub annual series). REIT P/FFO_t = P/E_t × net income_t ÷ FFO_t (shares cancel), FFO from SEC.
    const annual = metricRes.data?.series?.annual as Record<string, unknown> | undefined;
    const peSeries = series(annual, "pe");
    const yearOf = (d: string) => d.slice(0, 4);
    const pffoSeries = type === "reit" ? peSeries.flatMap(p => {
      const at = (f: string) => (vh[f] ?? []).find((r: FinancialValue) => yearOf(r.period.end) === yearOf(p.period))?.value;
      const ni = at("net_income"), da = at("depreciation_amortization"), gains = at("real_estate_sale_gains") ?? 0;
      return isNum(ni) && isNum(da) && ni + da - gains > 0 && ni > 0 ? [{ period: p.period, v: p.v * ni / (ni + da - gains) }] : [];
    }) : [];
    const own_history = { pe: peSeries, ev_ebitda: series(annual, "evEbitda"), ev_sales: series(annual, "evRevenue"), pb: series(annual, "pb"), p_ffo: pffoSeries };
    // Beta: Blume-adjusted raw regression beta by default; bottom-up peer beta when the raw beta is noisy or extreme.
    const rawSource = `Yahoo Finance ${BETA.lookback_years}y monthly adjusted closes vs S&P 500 (${BETA.market_index}), OLS regression`;
    const companyDe = parts && isNum(parts.debt) && isNum(targetCap) && targetCap > 0 ? parts.debt / targetCap : null;
    // Preserve the original eight-name window. Later peers must not move
    // into it just because an earlier one is missing leverage.
    const betaPeers = usableLeverage(companyDe)
      ? peers.slice(0,8).filter(p=>usableLeverage(p.debt_to_equity_market)) : [];
    const marketMonthlyP = soft(monthly(BETA.market_index));
    const fetchPeerBetas = () => pool(betaPeers, 4, async (p) => {
      const r = await betaFor(p.ticker);
      return { ticker: p.ticker, beta: r?.beta ?? p.finnhub_beta ?? null, beta_source: r ? `${BETA.lookback_years}y monthly regression` : "Finnhub basic financials (lookback not disclosed)", debt_to_equity: p.debt_to_equity_market ?? null };
    });
    const [rawBeta, diagnostics] = await Promise.all([betaFor(ticker), scheduled ? null : fetchPeerBetas()]);
    const skipPeerCharts = scheduled && decisiveRawBeta(rawBeta);
    const peerBetas = diagnostics ?? (skipPeerCharts ? [] : await fetchPeerBetas());
    const beta_detail = selectBeta({ raw: rawBeta, raw_source: rawBeta ? rawSource : "Finnhub basic financials beta (fallback; lookback not disclosed)", fallback_raw: pos(m.beta), peers: peerBetas, company_debt_to_equity: companyDe });
    if (skipPeerCharts && beta_detail)
      beta_detail.bottom_up_unavailable_reason = "Peer beta calculation skipped because the raw regression passed both checks.";
    const beta = beta_detail?.value ?? null;
    let dcf = null, dcf_unavailable_reason: string | null = null;
    if (!beta) dcf_unavailable_reason = "Company beta unavailable (regression and Finnhub)";
    else if (!treasury) dcf_unavailable_reason = "Risk-free rate unavailable (Treasury cache and refresh both failed)";
    else dcf = createDcfRunner(financials as DcfData, { beta, risk_free_rate: treasury.rate, price, mid_cycle_margin: midMargin, beta_detail, equity_risk_premium: erp });
    if (treasury?.cache?.stale) warnings.push(`Treasury refresh temporarily unavailable — using the last successful 10-year yield (as of ${treasury.date}).`);
    if (treasury?.observation_stale) warnings.push(`Risk-free rate is ${treasury.business_days_old} business days old (as of ${treasury.date}), older than ${TREASURY_STALE_BUSINESS_DAYS}.`);
    const risk_free_rate = treasury ? { rate: treasury.rate, as_of: treasury.date, tenor: "10-year par yield", source: treasury.source,
      refreshed_at: treasury.refreshed_at, fallback_used: treasury.cache.stale, business_days_old: treasury.business_days_old, stale: treasury.observation_stale } : null;

    const recs = Array.isArray(recRes.data) ? recRes.data : [];
    const r0 = recs[0];
    const {data:projectedRows,error:forecastError}=await forecasts;
    if (forecastError) throw forecastError;
    const as_of = new Date().toISOString();
    // The scheduled forecast already returned the issuer's independent analyst
    // comparison. Persist it separately from all financial model inputs.
    if (scheduled && benchmark.value && (!consensus || priority || !afterEvent(consensus.fetched_at, invalidatedAt))) {
      const symbol=listingSymbol;
      const saved=await db.from("target_consensus").upsert({
        symbol,...benchmark.value,fetched_at:benchmark.stamp ?? as_of,
      },{onConflict:"symbol"}).select("mean,low,high,analysts,fetched_at").maybeSingle();
      if (saved.data) {
        consensus=saved.data;
        inputs_hash=await makeHash();
      } else warnings.push("Forecast benchmark could not be saved.");
    }
    const ptRes = consensus ? {data:null,forbidden:false} : await finnhub(`stock/price-target?symbol=${ticker}`);
    const pt = ptRes.data;
    const targets = consensus ? { mean: Number(consensus.mean), high: num(consensus.high), low: num(consensus.low), count: consensus.analysts } : !ptRes.forbidden && pos(pt?.targetMean) ? { mean: pt.targetMean, high: num(pt.targetHigh), low: num(pt.targetLow), count: num(pt.numberOfAnalysts) } : null;

    // The stored timestamp records retrieval, not an analyst revision.
    // Undated fallback targets remain visible for comparison only.
    const retrievedAt = consensus?.fetched_at ?? null;
    const afterRefresh = !eventRow.error && afterEvent(retrievedAt, invalidatedAt) &&
      (!priority || (retrievedAt && Date.parse(retrievedAt) >= Date.parse(startedAt))) &&
      (eventTime === null || (retrievedAt && Date.parse(retrievedAt) > eventTime));
    const result = buildValuation({
      forecasts:projectedRows,
      previous_classification,
      ticker, company_name: financials.company_name ?? null, as_of, price, price_as_of: priceAsOf, price_source: "Finnhub quote (may be delayed)",
      sic, sic_description: financials.company_profile?.sic_description ?? null, years, diluted_shares: shares, net_claims,
      net_claims_detail: parts ? { ...parts, formula: "debt + preferred + NCI − cash − investments", tags: Object.fromEntries(Object.entries(bridge).filter(([k]) => k !== "notes").map(([k, v]) => [k, (v as FinancialValue | null)?.tag ?? null])), notes: bridge.notes ?? [] } : undefined,
      target, own_history, own_history_source: "Finnhub annual series (fiscal-year-end price ÷ reported fundamentals)" + (type === "reit" ? "; P/FFO = P/E × net income ÷ SEC FFO" : ""),
      equity_risk_premium: { rate: erp.rate, as_of: erp.as_of, source: erp.source, fallback: erp.fallback },
      risk_free_rate: treasury?.rate ?? null,
      target_inputs_source: {
        fcf_per_share_ttm: "Price ÷ Finnhub TTM price/FCF",
        revenue_growth: "Finnhub revenue growth TTM YoY (same source as peers)", ebit_margin: "Finnhub operating margin TTM (same source as peers)", eps_ttm: "Finnhub epsTTM", forward_eps: "price ÷ Finnhub forwardPE", bvps: "Finnhub book value per share (latest quarter)",
        ebitda_ttm: "Finnhub enterprise value ÷ EV/EBITDA TTM", sales_ttm: "Finnhub enterprise value ÷ EV/Revenue TTM",
        ffo_per_share: "SEC: (net income + D&A − real-estate sale gains) ÷ diluted shares", mid_cycle_ebitda: "SEC: average EBIT margin × latest revenue + latest D&A",
        mid_cycle_eps: "SEC: average net margin (5 years) × latest revenue ÷ diluted shares",
        diluted_shares: "SEC annual weighted-average diluted shares", net_claims: "SEC audited equity bridge" },
      peers, peer_notes, peer_selection, dcf, dcf_unavailable_reason, beta: rawBeta?.beta ?? pos(m.beta), volatility_1y: volatility, reported_market_cap: targetCap,
      analyst: { retrieved_at: afterRefresh ? retrievedAt : null, recommendation: r0 ? { period: r0.period, strong_buy: r0.strongBuy ?? 0, buy: r0.buy ?? 0, hold: r0.hold ?? 0, sell: r0.sell ?? 0, strong_sell: r0.strongSell ?? 0 } : null,
        targets, targets_reason: targets ? null : ANALYST_TARGETS_UNAVAILABLE, source: consensus ? "Yahoo Finance targets retrieved " + consensus.fetched_at + " · Finnhub recommendations" : "Finnhub analyst data" },
      warnings,
      data_sources: [
        ...(projectedRows.length ? [{name:"Yahoo Finance earningsTrend",used_for:"Fiscal EPS and revenue estimates, EBITDA and cash flow margins",as_of:benchmark.stamp ?? as_of}] : []),
        { name: "SEC EDGAR companyfacts (10-K)", used_for: "Classification history, DCF inputs, equity bridge, FFO", as_of: financials.fetched_at ?? null },
        { name: "Finnhub quote", used_for: "Current price", as_of: priceAsOf },
        { name: "Finnhub basic financials", used_for: "Beta, trailing/forward multiples, peer multiples", as_of },
        { name: "Finnhub peers", used_for: "Peer group", as_of },
        { name: "Finnhub recommendation trends", used_for: "Analyst recommendation counts", as_of: r0?.period ?? null },
        { name: "Yahoo Finance monthly chart (5y) vs S&P 500", used_for: "Raw and peer regression betas", as_of },
        { name: "Yahoo Finance daily chart (1y)", used_for: "One-year price volatility", as_of },
        { name: "U.S. Treasury daily par yield curve (10-year)", used_for: "Risk-free rate", as_of: treasury?.date ?? null },
        { name: erp.fallback ? "Equity risk premium fallback" : "Damodaran implied ERP (S&P 500, monthly)", used_for: "Equity risk premium", as_of: erp.as_of },
        { name: "Finnhub annual metric series", used_for: "Own-history multiples and peers' through-cycle multiples", as_of },
      ],
    });
    const full = { ...result, listed_peers_version: 1, reused_forecast_at:benchmark.stamp ?? null,
      site_cache: override || eventRow.error || consensusRow.error ? null :
        { consensus: consensus?.fetched_at ?? null, invalidated: invalidatedAt },
      calculation_started_at: startedAt, risk_free_rate, news_trigger_at: eventTime === null ? null : new Date(eventTime).toISOString() };
    const snapshot = scheduled && !override ? {
      ...full, archive_input: { cik: financials.cik, sic, prices: archivePrices },
    } : full;
    const { error: writeError } = await db.from("valuations").upsert({ ticker, as_of, inputs_hash, result: snapshot });
    if (result.review.required) {
      const { data: prior } = await db.from("valuation_reviews").select("status,approved_fair_value").eq("ticker", ticker).maybeSingle();
      const stillApproved = prior?.status === "approved" && isNum(Number(prior.approved_fair_value)) && isNum(result.fair_value) && Math.abs(result.fair_value / Number(prior.approved_fair_value) - 1) <= REVIEW.approval_tolerance;
      if (!stillApproved) await db.from("valuation_reviews").upsert({ ticker, status: "pending", fair_value: result.fair_value, price, reason: result.review.reason, engine_version: result.engine_version, flagged_at: as_of, approved_fair_value: null, approved_by: null, approved_at: null });
    }
    await db.from("classification_state").upsert({ ticker, type: result.classification.type, period_end: years[0]?.period_end ?? null, updated_at: as_of });
    if (writeError) console.error("valuation cache write failed", writeError.message);
    return reply(await shape({ ...full, cache: { hit: false, as_of, inputs_hash } }));
  } catch (error) {
    if (error instanceof BudgetWait) return reply({error:"validation_budget_wait"},503);
    const status = (error as { status?: number }).status;
    if (status && status >= 400 && status < 500) return reply({ error: (error as Error).message }, status);
    if (error instanceof FinnhubRateLimitError || (error instanceof Error && /\b429\b/.test(error.message))) return reply({ error: "Market data is busy right now. Try again in a minute." }, 503);
    return reply({ error: error instanceof DataTimeoutError ? TEMPORARY_DATA_MESSAGE : error instanceof Error ? error.message : "Valuation unavailable." }, 503);
  }
});
