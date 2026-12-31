import { balancedTarget, opinionScore } from "./balance.ts";
import { project, type Forecast } from "./projected.ts";
import { MODEL_VERSION, TARGET_REVISION, PROJECTED } from "./config.ts";
import { ANALYST_TARGETS_UNAVAILABLE, CONFIDENCE, DEFAULT_WEIGHTS, ERP, FORWARD_EXIT, PEERS, RELATIVE, RELATIVE_METHODS, REVIEW, RISK, SCENARIOS, SCENARIO_PROBABILITIES, VERDICT,
  type CompanyType, type MethodId, type ScenarioName, type ScenarioSpec } from "./config.ts";
import { classifyWithHysteresis, type Classification, type YearRow } from "./classify.ts";
import { SANITY } from "./config.ts";
import { isNum, quantile } from "./stats.ts";
import { adjustMultiple, historyStats, type AdjustedMultiple, type SeriesPoint } from "./relative.ts";

export interface PeerMetrics {
  ticker: string; market_cap: number | null;
  pe_ttm?: number | null; forward_pe?: number | null; pb?: number | null; ev_ebitda?: number | null; ev_sales?: number | null; p_ffo?: number | null; p_fcf?: number | null;
  finnhub_beta?: number | null; debt_to_equity_market?: number | null; enterprise_value?: number | null;
  /** Trailing revenue growth and EBIT margin (decimals) for the growth/quality regression. */
  revenue_growth?: number | null; ebit_margin?: number | null;
  /** Through-cycle (own 7-year median) multiples, used for cyclical targets. */
  ev_ebitda_mid?: number | null; pe_mid?: number | null;
}
export type HistoryKey = "pe" | "ev_ebitda" | "ev_sales" | "pb" | "p_ffo";
export interface ReverseDcf { implied_start_growth: number | null; implied_cagr_5y: number | null; base_cagr_5y: number; price: number; wacc: number; ebit_margin: number; forecast_years: number; note: string }
export type PeerMultipleKey = "pe_ttm" | "forward_pe" | "pb" | "ev_ebitda" | "ev_sales" | "p_ffo" | "ev_ebitda_mid" | "pe_mid" | "p_fcf";
export interface DcfScenarioParams { revenue_growth_shift: number; margin_factor: number; wacc_adjustment: number; exit_multiple: number | null; mid_cycle: boolean;
  /** Two-stage 10-year horizon (stable compounders, mature). */ two_stage?: boolean;
  /** Starting growth replacing the latest-year growth (cyclicals: through-cycle lookback CAGR, never a boom year). */ base_growth_override?: number | null;
  /** Solve the market-implied growth (base case only). */ reverse?: boolean }
export interface DcfRun {
  gordon_per_share: number; gordon_tv_pct: number; exit_per_share: number | null; exit_tv_pct: number | null; wacc: number;
  base_revenue_growth: number; assumptions: Record<string, unknown>; model?: Record<string, unknown>;
  reverse_dcf?: ReverseDcf | null;
}
/** Runs a full DCF for one scenario. Throws an Error whose message explains why the DCF is unavailable. */
export type DcfRunner = (params: DcfScenarioParams) => DcfRun;

export interface AnalystInput {
  retrieved_at?: string | null;
  recommendation: { period: string; strong_buy: number; buy: number; hold: number; sell: number; strong_sell: number } | null;
  targets: { mean: number; high: number | null; low: number | null; count: number | null } | null;
  targets_reason?: string | null; source: string;
}
export interface ValuationInput {
  forecasts?: Forecast[];
  /** Stored classification from the previous valuation (hysteresis). */
  previous_classification?: CompanyType | null;
  ticker: string; company_name: string | null; as_of: string;
  price: number; price_as_of: string | null; price_source: string;
  sic: number | null; sic_description: string | null; years: YearRow[];
  diluted_shares: number | null;
  /** Debt + preferred + NCI − cash − investments (dollars) for EV → equity; null when the audited bridge is unavailable. */
  net_claims: number | null; net_claims_detail?: Record<string, unknown>;
  target: { fcf_per_share_ttm?: number | null; eps_ttm: number | null; forward_eps: number | null; bvps: number | null; ebitda_ttm: number | null; sales_ttm: number | null;
    ffo_per_share: number | null; mid_cycle_ebitda: number | null; mid_cycle_eps?: number | null;
    /** Same-source (Finnhub TTM) growth and EBIT margin as the peers, for the growth/quality adjustment. */
    revenue_growth?: number | null; ebit_margin?: number | null };
  /** Company's own fiscal-year multiples (Finnhub annual series: fiscal-year-end price ÷ filed fundamentals). */
  own_history?: Partial<Record<HistoryKey, SeriesPoint[]>>; own_history_source?: string;
  /** Equity risk premium used in the DCF (reported in the result). */
  equity_risk_premium?: { rate: number; as_of: string | null; source: string; fallback: boolean } | null;
  /** 10-year Treasury yield (decimal) for the forward exit-multiple discount rate. */
  risk_free_rate?: number | null;
  target_inputs_source?: Record<string, string>;
  peers: PeerMetrics[]; peer_notes?: string[]; peer_selection?: Record<string, unknown>;
  dcf: DcfRunner | null; dcf_unavailable_reason?: string | null;
  beta: number | null; volatility_1y: number | null;
  /** Provider market cap (USD) to cross-check price × audited diluted shares for unit errors. */
  reported_market_cap?: number | null;
  analyst: AnalystInput; data_sources: { name: string; used_for: string; as_of?: string | null }[]; warnings?: string[];
}

const LABELS: Record<MethodId, string> = {
  dcf_gordon: "DCF (Gordon growth)", dcf_exit: "DCF (exit multiple)", peer_comps: "Peer comps (P/E, EV/EBITDA)",
  forward_multiples: "Forward multiples (forward P/E, EV/EBITDA)", ev_ebitda: "EV/EBITDA comps", ev_sales: "EV/Sales comps",
  pb: "Price / book comps", pe: "Price / earnings comps", p_ffo: "Price / FFO comps",
  relative_peers: "Peer multiples (P/E, EV/EBITDA, P/FCF or EV/Sales)", own_history: "Own historical multiples", forward_exit: "Exit multiple (2-year forward EPS × peers' forward P/E)",
};
const SCENARIO_NAMES: ScenarioName[] = ["bear", "base", "bull"];
const fin = (v: unknown): number | null => isNum(v) ? v : null;

export interface PeerStats { key: PeerMultipleKey; values: { ticker: string; multiple: number; included: boolean; eligible?: boolean; reason: string | null }[]; used: number[]; median: number | null; p25: number | null; p75: number | null }
/** Positive finite multiples, Tukey 1.5×IQR outlier removal, median not mean. */
export function peerStats(peers: PeerMetrics[], key: PeerMultipleKey, logScale = false): PeerStats {
  const raw = peers.flatMap(p => { const m = p[key]; return isNum(m) ? [{ ticker: p.ticker, multiple: m }] : []; });
  const range = SANITY.multiple_ranges[key];
  const implausible = (m: number) => range !== undefined && m > 0 && (m < range[0] || m > range[1]);
  const positive = raw.filter(r => r.multiple > 0 && !implausible(r.multiple));
  const scale = (m: number) => logScale ? Math.log(m) : m;
  let lo = -Infinity, hi = Infinity;
  if (positive.length >= PEERS.iqr_min_count) {
    // A double and a half are equally distant in log space. Only the
    // outlier screen changes scale. Medians stay in multiple units.
    const sample = positive.map(r => scale(r.multiple));
    const q1 = quantile(sample, 0.25) as number, q3 = quantile(sample, 0.75) as number;
    lo = q1 - PEERS.iqr_k * (q3 - q1); hi = q3 + PEERS.iqr_k * (q3 - q1);
  }
  const values = raw.map(r => {
    const reason = r.multiple <= 0 ? "Nonpositive multiple"
      : implausible(r.multiple) ? `Implausible ${key} ${r.multiple.toFixed(1)}× (plausible ${range![0]}–${range![1]}×), excluded before outlier removal`
      : scale(r.multiple) < lo || scale(r.multiple) > hi ? `Outlier outside ${PEERS.iqr_k}× ${logScale ? "log " : ""}IQR fences`
      : null;
    return { ...r, included: reason === null, eligible: r.multiple > 0 && !implausible(r.multiple), reason };
  });
  const used = values.filter(v => v.included).map(v => v.multiple);
  const ok = used.length >= PEERS.min_multiples;
  return { key, values, used, median: ok ? quantile(used, 0.5) : null, p25: ok ? quantile(used, 0.25) : null, p75: ok ? quantile(used, 0.75) : null };
}

export interface MethodResult {
  id: MethodId; label: string; status: "used" | "dropped" | "cross_check" | "flagged"; default_weight: number; weight: number; flags?: string[];
  value_per_share: number | null; reason: string | null; inputs: Record<string, unknown>;
  scenarios: Record<ScenarioName, number | null>; tv_pct?: number | null;
}

/** Re-normalizes weights over available methods; zero-weight methods never receive weight. */
export function normalizeWeights(defaults: Partial<Record<MethodId, number>>, available: Set<MethodId>) {
  const entries = Object.entries(defaults) as [MethodId, number][];
  const total = entries.filter(([id, w]) => available.has(id) && w > 0).reduce((s, [, w]) => s + w, 0);
  const weights: Partial<Record<MethodId, number>> = {};
  for (const [id, w] of entries) weights[id] = total > 0 && available.has(id) ? w / total : 0;
  const defaultTotal = entries.reduce((s, [, w]) => s + w, 0);
  return { weights, available_share: defaultTotal > 0 ? total / defaultTotal : 0 };
}

export function verdictFor(upside: number | null) {
  if (upside === null) return "Insufficient data" as const;
  if (upside >= VERDICT.undervalued_min_upside) return "Undervalued" as const;
  if (upside <= VERDICT.overvalued_max_upside) return "Overvalued" as const;
  return "Fairly valued" as const;
}

export function riskLabel(beta: number | null, volatility: number | null) {
  const reasons: string[] = [];
  if (beta === null && volatility === null) return { label: null, beta, volatility_1y: volatility, reasons: ["Beta and one-year volatility unavailable"], thresholds: RISK };
  const high = (beta !== null && beta > RISK.beta_high) || (volatility !== null && volatility > RISK.volatility_high);
  const low = (beta === null || beta < RISK.beta_low) && (volatility === null || volatility < RISK.volatility_low);
  if (beta !== null) reasons.push(`Beta ${beta.toFixed(2)} (low < ${RISK.beta_low}, high > ${RISK.beta_high})`); else reasons.push("Beta unavailable");
  if (volatility !== null) reasons.push(`1-year volatility ${(volatility * 100).toFixed(1)}% (low < ${RISK.volatility_low * 100}%, high > ${RISK.volatility_high * 100}%)`); else reasons.push("1-year volatility unavailable");
  return { label: high ? "High" as const : low ? "Low" as const : "Medium" as const, beta, volatility_1y: volatility, reasons, thresholds: RISK };
}

function scenarioGrowthShift(spec: ScenarioSpec, baseGrowth: number) {
  return spec.growth_shift_sign * Math.max(spec.growth_shift_min_abs, Math.abs(baseGrowth) * spec.growth_shift_rel);
}

export function buildValuation(input: ValuationInput) {
  const warnings = [...(input.warnings ?? [])];
  const classification: Classification = classifyWithHysteresis(input.sic, input.years, input.previous_classification ?? null);
  const type: CompanyType = classification.type;
  const projection = project(input,type,peerStats);
  const projectedMethod: MethodId = type==="financial"?"pe":type==="unprofitable_growth"?"ev_sales":"relative_peers";
  const defaults:Partial<Record<MethodId,number>> = projection && projectedMethod==="relative_peers"
    ? {relative_peers:PROJECTED.peers,dcf_exit:PROJECTED.dcf,own_history:PROJECTED.history,dcf_gordon:0}
    : DEFAULT_WEIGHTS[type];
  const shares = fin(input.diluted_shares), netClaims = fin(input.net_claims), price = input.price;
  const t = input.target;
  const stats = Object.fromEntries((["pe_ttm", "forward_pe", "pb", "ev_ebitda", "ev_sales", "p_ffo", "ev_ebitda_mid", "pe_mid", "p_fcf"] as PeerMultipleKey[]).map(k => [k, peerStats(input.peers, k)])) as Record<PeerMultipleKey, PeerStats>;
  const pick = (s: PeerStats, name: ScenarioName) => name === "bear" ? s.p25 : name === "bull" ? s.p75 : s.median;
  const peerInputs = (s: PeerStats) => ({ multiple_key: s.key, median: s.median, p25: s.p25, p75: s.p75, peers: s.values });

  // Equity-direct and EV-based comps. EV methods: EV → equity bridge → per share. Never P/E on EBITDA.
  const equityComp = (key: PeerMultipleKey, metric: number | null, metricName: string) => (name: ScenarioName) => {
    const m = pick(stats[key], name);
    if (m === null) throw new Error(`Fewer than ${PEERS.min_multiples} usable peer ${key} multiples after outlier removal; comps method dropped`);
    if (metric === null || metric <= 0) throw new Error(`Target ${metricName} unavailable or nonpositive`);
    return m * metric;
  };
  const evComp = (key: PeerMultipleKey, metric: number | null, metricName: string) => (name: ScenarioName) => {
    const m = pick(stats[key], name);
    if (m === null) throw new Error(`Fewer than ${PEERS.min_multiples} usable peer ${key} multiples after outlier removal; comps method dropped`);
    if (metric === null || metric <= 0) throw new Error(`Target ${metricName} unavailable or nonpositive`);
    if (netClaims === null) throw new Error("Audited equity bridge (debt, cash, investments, preferred, NCI) unavailable");
    if (shares === null || shares <= 0) throw new Error("Audited diluted shares unavailable");
    return (m * metric - netClaims) / shares;
  };
  const blendOf = (parts: Record<string, (n: ScenarioName) => number>) => {
    const reasons: string[] = [];
    return { reasons, run: (name: ScenarioName) => {
      const values: number[] = [];
      for (const [label, fn] of Object.entries(parts)) {
        try { values.push(fn(name)); } catch (e) { if (name === "base") reasons.push(`${label}: ${(e as Error).message}`); }
      }
      if (!values.length) throw new Error(reasons.join("; ") || "No sub-multiple available");
      return values.reduce((s, v) => s + v, 0) / values.length;
    } };
  };

  // DCF scenario runs (full reruns).
  const midCycle = type === "cyclical";
  const twoStage = SANITY.two_stage_types.includes(type);
  const cappedStart = (g: number | null | undefined) => isNum(g) ? Math.min(g, SANITY.two_stage_max_start_growth) : g ?? null;
  // Cyclicals: the exit multiple is the peers' through-cycle EV/EBITDA, never a peak multiple on mid-cycle EBITDA.
  const exitBase = midCycle ? stats.ev_ebitda_mid.median : stats.ev_ebitda.median;
  const dcfRuns: Partial<Record<ScenarioName, DcfRun>> = {};
  const dcfErrors: Partial<Record<ScenarioName, string>> = {};
  const needsDcf = Boolean(defaults.dcf_gordon !== undefined || defaults.dcf_exit !== undefined);
  if (needsDcf && input.dcf) {
    let baseGrowth = 0;
    for (const name of ["base", "bear", "bull"] as ScenarioName[]) {
      const spec = SCENARIOS[name];
      try {
        const run = input.dcf({ revenue_growth_shift: name === "base" ? 0 : scenarioGrowthShift(spec, baseGrowth), margin_factor: spec.margin_factor,
          wacc_adjustment: spec.wacc_adjustment, exit_multiple: exitBase === null ? null : exitBase * spec.exit_multiple_factor,
          // Cyclicality-risk high-growth names keep their methods, but the bear case assumes mid-cycle margins.
          mid_cycle: midCycle || (name === "bear" && classification.metrics.cyclicality_risk),
          two_stage: twoStage, base_growth_override: midCycle ? classification.metrics.revenue_cagr : twoStage ? cappedStart(classification.metrics.revenue_cagr) : null, reverse: name === "base" });
        if (name === "base") baseGrowth = run.base_revenue_growth;
        dcfRuns[name] = run;
      } catch (e) { dcfErrors[name] = e instanceof Error ? e.message : "DCF unavailable"; if (name === "base") break; }
    }
  }
  const dcfReason = !input.dcf ? input.dcf_unavailable_reason ?? "DCF inputs unavailable" : dcfErrors.base ?? null;

  const builders: Partial<Record<MethodId, { run: (n: ScenarioName) => number; inputs: Record<string, unknown>; precheck?: string | null; tv?: (n: ScenarioName) => number | null }>> = {};
  builders.dcf_gordon = { precheck: dcfReason, run: n => { const r = dcfRuns[n]; if (!r) throw new Error(dcfErrors[n] ?? "DCF unavailable"); return r.gordon_per_share; },
    tv: n => dcfRuns[n]?.gordon_tv_pct ?? null, inputs: { mid_cycle_margins: midCycle, base: dcfRuns.base?.assumptions ?? null } };
  builders.dcf_exit = { precheck: dcfReason ?? (exitBase === null ? `Fewer than ${PEERS.min_multiples} usable peer EV/EBITDA multiples for the exit multiple (own multiple is not used: circular)` : null),
    run: n => { const r = dcfRuns[n]; if (!r || r.exit_per_share === null) throw new Error(dcfErrors[n] ?? "Exit-multiple DCF unavailable"); return r.exit_per_share; },
    tv: n => dcfRuns[n]?.exit_tv_pct ?? null, inputs: { exit_multiple_base: exitBase, exit_multiple_source: midCycle ? "peer median of 7-year median EV/EBITDA (through-cycle)" : "peer median EV/EBITDA (trailing)", mid_cycle_margins: midCycle, peer_ev_ebitda: peerInputs(midCycle ? stats.ev_ebitda_mid : stats.ev_ebitda) } };
  // ---- Relative valuation (primary). Forward and trailing are never mixed: each sub-multiple uses the same basis on both sides.
  type Mult = { bear: number; base: number; bull: number; info: Record<string, unknown> };
  const byTicker = new Map(input.peers.map(p => [p.ticker, p]));
  const adjusted = (key: PeerMultipleKey, regress: boolean): AdjustedMultiple | null => {
    const s = stats[key];
    if (!regress) return isNum(s.median) && isNum(s.p25) && isNum(s.p75) ? { basis: "median", multiple: s.median, p25: s.p25, p75: s.p75, median: s.median, fit: null, reason: "Plain peer median of through-cycle multiples (no growth adjustment)." } : null;
    return adjustMultiple(s.values.filter(v => v.included).map(v => ({ multiple: v.multiple, growth: fin(byTicker.get(v.ticker)?.revenue_growth), margin: fin(byTicker.get(v.ticker)?.ebit_margin) })),
      { growth: fin(t.revenue_growth), margin: fin(t.ebit_margin) }, s, { key, quality: type !== "financial" && type !== "reit" });
  };
  const peerMult = (key: PeerMultipleKey, regress: boolean, basis: string): Mult | null => {
    const a = adjusted(key, regress);
    // Keep comparability screens on unmodified data. Estimate a partial repricing
    // in log space, preserving reciprocal symmetry for premiums and discounts.
    if (a && key === "forward_pe" && regress && useForwardPe && ownFwdPe !== null
        && type !== "financial" && type !== "reit") {
      const w = FORWARD_EXIT.peer_log_weight;
      const blendPE = (multiple: number) => ownFwdPe ** (1 - w) * multiple ** w;
      const base = blendPE(a.multiple);
      return { bear: blendPE(a.p25), base, bull: blendPE(a.p75),
        info: { multiple_key: key, basis, adjustment: a.basis, adjustment_note: a.reason,
          fit: a.fit, median: a.median, adjusted_peer_pe: a.multiple, own_forward_pe: ownFwdPe,
          peer_log_weight: w, applied_multiple: base, peers: stats[key].values } };
    }
    return a ? { bear: a.p25, base: a.multiple, bull: a.p75, info: { multiple_key: key, basis, adjustment: a.basis, adjustment_note: a.reason, fit: a.fit, median: a.median, applied_multiple: a.multiple, peers: stats[key].values } } : null;
  };
  const apply = (mult: Mult | null, missing: string, metric: number | null, metricName: string, ev: boolean) => (name: ScenarioName) => {
    if (!mult) throw new Error(missing);
    if (metric === null || metric <= 0) throw new Error(`Target ${metricName} unavailable or nonpositive`);
    const m = mult[name];
    if (!ev) return m * metric;
    if (netClaims === null) throw new Error("Audited equity bridge (debt, cash, investments, preferred, NCI) unavailable");
    if (shares === null || shares <= 0) throw new Error("Audited diluted shares unavailable");
    return (m * metric - netClaims) / shares;
  };
  const fewPeers = (key: string) => `Fewer than ${PEERS.min_multiples} usable peer ${key} multiples after outlier removal`;
  const fwdRatio = isNum(t.forward_eps) && isNum(t.eps_ttm) && t.eps_ttm > 0 ? t.forward_eps / t.eps_ttm : null;
  const fwdBlocked = fwdRatio !== null && fwdRatio > SANITY.forward_vs_trailing_eps_max;
  const ownFwdPe = isNum(t.forward_eps) && t.forward_eps > 0 ? price / t.forward_eps : null;
  const peerFwdPe = stats.forward_pe.median;
  const fwdPeRatio = ownFwdPe !== null && isNum(peerFwdPe) && peerFwdPe > 0 ? ownFwdPe / peerFwdPe : null;
  const [fwdLo, fwdHi] = FORWARD_EXIT.own_vs_peer_forward_pe;
  const fwdNotComparable = fwdPeRatio !== null && (fwdPeRatio < fwdLo || fwdPeRatio > fwdHi);
  const useForwardPe = !fwdNotComparable && !midCycle && !fwdBlocked && isNum(t.forward_eps) && t.forward_eps > 0 && stats.forward_pe.median !== null;
  const peBasis = midCycle ? (RELATIVE.cyclical_blend_current ? "cyclical blend: half mid-cycle (company mid-cycle EPS × peers' 7-year median P/E), half current (TTM EPS × peers' TTM P/E)" : "mid-cycle (company mid-cycle EPS × peers' 7-year median P/E)") : useForwardPe ? "forward on both sides (next-twelve-months EPS estimate × blended company and peer forward P/E)"
    : `trailing on both sides (company TTM EPS × peers' TTM P/E)${fwdBlocked ? `; forward EPS is ${fwdRatio!.toFixed(1)}× trailing (limit ${SANITY.forward_vs_trailing_eps_max}×), so forward P/E is not used` : fwdNotComparable ? "; forward P/E outside peer comparability band" : "; forward estimates unavailable for the company or peers"}`;
  const peMult = midCycle ? peerMult("pe_mid", false, peBasis) : peerMult(useForwardPe ? "forward_pe" : "pe_ttm", true, peBasis);
  const evMult = midCycle ? peerMult("ev_ebitda_mid", false, "mid-cycle (company mid-cycle EBITDA × peers' 7-year median EV/EBITDA)") : peerMult("ev_ebitda", true, "trailing on both sides (forward EBITDA estimates not available on current data plan)");
  const evSalesMult = peerMult("ev_sales", true, "trailing on both sides (forward revenue estimates not available on current data plan)");
  const pfcfMult = peerMult("p_fcf", true, "trailing on both sides (company TTM FCF per share × peers' TTM price/FCF)");
  const fcfPerShare = fin(t.fcf_per_share_ttm);
  const profitable = (isNum(t.forward_eps) && t.forward_eps > 0) || (isNum(t.eps_ttm) && t.eps_ttm > 0) || (isNum(t.ebitda_ttm) && t.ebitda_ttm > 0);
  const relParts: Record<string, (n: ScenarioName) => number> = midCycle ? {
    "P/E (mid-cycle)": apply(peMult, fewPeers("7-year median P/E"), fin(t.mid_cycle_eps), "mid-cycle EPS", false),
    "EV/EBITDA (mid-cycle)": apply(evMult, fewPeers("7-year median EV/EBITDA"), fin(t.mid_cycle_ebitda), "mid-cycle EBITDA", true),
    ...(RELATIVE.cyclical_blend_current ? {
      "P/E (current, trailing)": apply(peerMult("pe_ttm", false, "current: company TTM EPS × peers' TTM P/E (median)"), fewPeers("P/E"), fin(t.eps_ttm), "trailing EPS", false),
      "EV/EBITDA (current, trailing)": apply(peerMult("ev_ebitda", false, "current: company TTM EBITDA × peers' TTM EV/EBITDA (median)"), fewPeers("EV/EBITDA"), fin(t.ebitda_ttm), "EBITDA", true),
    } : {}),
  } : {
    [useForwardPe ? "P/E (forward)" : "P/E (trailing)"]: apply(peMult, fewPeers(useForwardPe ? "forward P/E" : "P/E"), useForwardPe ? fin(t.forward_eps) : fin(t.eps_ttm), useForwardPe ? "forward EPS" : "trailing EPS", false),
    "EV/EBITDA (trailing)": apply(evMult, fewPeers("EV/EBITDA"), fin(t.ebitda_ttm), "EBITDA", true),
    // EV/Sales prices revenue regardless of margin, so it only values companies without positive earnings or EBITDA;
    // for profitable companies it marks high-margin businesses down to their low-margin peers' sales multiple.
    ...(profitable ? {} : { "EV/Sales (trailing)": apply(evSalesMult, fewPeers("EV/Sales"), fin(t.sales_ttm), "revenue", true) }),
    // Cash conversion: EBITDA multiples miss capital intensity (e.g. peers spending 40% of revenue on capex);
    // price / free cash flow compares what each business actually converts to cash.
    "P/FCF (trailing)": apply(pfcfMult, fewPeers("P/FCF"), fcfPerShare, "free cash flow per share", false),
  };
  const leverage = netClaims !== null && isNum(t.ebitda_ttm) && t.ebitda_ttm > 0 ? netClaims / t.ebitda_ttm : null;
  const profile = midCycle ? "cycle" : !profitable ? "loss"
    : leverage !== null && leverage >= RELATIVE.leverage_cutoff ? "leveraged"
    : type === "high_growth" ? "growth" : "stable";
  const mix = RELATIVE.mix[profile];
  const components: Array<{label: string; value: number; weight: number}> = [];
  const partReasons: string[] = [];
  const rel = { reasons: partReasons, run: (name: ScenarioName) => {
    const parts = [];
    for (const [label, fn] of Object.entries(relParts)) {
      const weight = label.startsWith("P/E") ? mix.earnings : label.startsWith("EV/EBITDA") ? mix.enterprise
        : label.startsWith("P/FCF") ? mix.cash : mix.sales;
      if (!weight) continue;
      try {
        const value = fn(name);
        if (!isNum(value)) throw new Error("Non-finite component");
        parts.push({ label, value, weight });
      } catch (e) { if (name === "base") partReasons.push(label + ": " + (e as Error).message); }
    }
    const sum = parts.reduce((n, p) => n + p.weight, 0);
    if (!sum) throw new Error(partReasons.join("; ") || "No sub-multiple available");
    if (name === "base") components.push(...parts.map(p => ({ ...p, weight: p.weight / sum })));
    return parts.reduce((n, p) => n + p.value * p.weight, 0) / sum;
  } };
  builders.relative_peers = { run: rel.run, inputs: { profile, leverage, components, target_fcf_per_share_ttm: fcfPerShare, pe_basis: peBasis, mid_cycle: midCycle, target_eps_ttm: t.eps_ttm, target_forward_eps: t.forward_eps, target_ebitda_ttm: t.ebitda_ttm, target_sales_ttm: t.sales_ttm,
    target_mid_cycle_eps: t.mid_cycle_eps ?? null, target_mid_cycle_ebitda: t.mid_cycle_ebitda, target_revenue_growth: t.revenue_growth ?? null, target_ebit_margin: t.ebit_margin ?? null,
    net_claims: netClaims, diluted_shares: shares, sub_methods: { pe: peMult?.info ?? null, ev_ebitda: evMult?.info ?? null, ev_sales: midCycle ? null : evSalesMult?.info ?? null, p_fcf: midCycle ? null : pfcfMult?.info ?? null }, sub_method_notes: rel.reasons } };
  // ---- Forward exit multiple: where the stock should trade in a year if it earns what analysts expect and is priced
  // like its peers. Year-2 EPS = next-twelve-months EPS × (1 + faded implied growth); value in a year = year-2 EPS ×
  // peers' forward P/E (growth-adjusted, the exit multiple); discounted one year at the cost of equity.
  const fwdPeMult = !fwdBlocked && isNum(t.forward_eps) && t.forward_eps > 0 && stats.forward_pe.median !== null
    ? peerMult("forward_pe", !midCycle, midCycle ? "peers' forward P/E (median; current-cycle view)" : "peers' forward P/E, growth-adjusted") : null;
  const impliedG = fwdRatio !== null ? Math.min(FORWARD_EXIT.implied_growth_max, Math.max(FORWARD_EXIT.implied_growth_min, fwdRatio - 1)) : null;
  const revG = isNum(t.revenue_growth) ? t.revenue_growth : null;
  const useRev = revG !== null && (FORWARD_EXIT.prefer_revenue_growth || impliedG === null);
  const g2Source = useRev ? "faded trailing revenue growth (Finnhub TTM, same source as peers)" : impliedG !== null ? "faded analyst-implied EPS growth (forward ÷ trailing EPS)" : null;
  const g2Base = useRev ? (revG as number) * FORWARD_EXIT.fade : impliedG !== null ? impliedG * FORWARD_EXIT.fade : null;
  const g2Max = midCycle ? FORWARD_EXIT.cyclical_year2_growth_max : FORWARD_EXIT.year2_growth_max;
  const g2 = g2Base === null ? null : Math.min(g2Max, Math.max(FORWARD_EXIT.year2_growth_min, g2Base));
  const rf = fin(input.risk_free_rate), erpRate = input.equity_risk_premium?.rate ?? ERP.fallback, keBeta = fin(input.beta);
  const ke = rf !== null && keBeta !== null ? Math.min(FORWARD_EXIT.ke_max, Math.max(FORWARD_EXIT.ke_min, rf + keBeta * erpRate)) : null;
  builders.forward_exit = {
    precheck: fwdBlocked ? `Forward EPS is ${fwdRatio!.toFixed(1)}× trailing (limit ${SANITY.forward_vs_trailing_eps_max}×); exit multiple not used`
      : !(isNum(t.forward_eps) && t.forward_eps > 0) ? "Next-twelve-months EPS estimate unavailable or nonpositive"
      : !fwdPeMult ? fewPeers("forward P/E")
      : fwdNotComparable ? `The stock trades at ${ownFwdPe!.toFixed(1)}× forward earnings against a peer median of ${peerFwdPe!.toFixed(1)}× (allowed ${fwdLo}×–${fwdHi}× of peers): the market is pricing its forward earnings as ${fwdPeRatio! < fwdLo ? "peak-cycle or one-off" : "depressed or not yet representative"}, so they are not priced at a peer multiple`
      : g2 === null ? "No growth basis for year-2 EPS" : ke === null ? "Cost of equity unavailable (risk-free rate or beta missing)" : null,
    run: (name: ScenarioName) => {
      const spec = SCENARIOS[name];
      const g = (g2 as number) + (name === "base" ? 0 : scenarioGrowthShift(spec, g2 as number));
      const eps2 = (t.forward_eps as number) * (1 + g);
      const mult = fwdPeMult!.base * spec.exit_multiple_factor;
      return (eps2 * mult) / (1 + (ke as number) + spec.wacc_adjustment);
    },
    inputs: { forward_eps: t.forward_eps, trailing_eps: t.eps_ttm, implied_growth: impliedG, own_forward_pe: ownFwdPe, peer_forward_pe_median: peerFwdPe, own_vs_peer_forward_pe: fwdPeRatio, year2_growth: g2, year2_growth_source: g2Source, year2_eps: isNum(t.forward_eps) && g2 !== null ? t.forward_eps * (1 + g2) : null,
      exit_multiple: fwdPeMult?.base ?? null, exit_multiple_info: fwdPeMult?.info ?? null, cost_of_equity: ke, risk_free_rate: rf, beta: keBeta, equity_risk_premium: erpRate,
      formula: "value = next-twelve-months EPS × (1 + year-2 growth) × applied forward P/E ÷ (1 + cost of equity)" },
  };

  // Own-history multiples: the company's median fiscal-year multiple (25th–75th percentile for bear/bull) applied to current metrics.
  const histYears = midCycle ? RELATIVE.cyclical_history_years : RELATIVE.history_years;
  const ranges = SANITY.multiple_ranges;
  const rangeOf = (key: HistoryKey) => key === "pe" ? ranges.pe_ttm : ranges[key];
  const histMult = (key: HistoryKey): Mult | null => {
    const h = historyStats(input.own_history?.[key], histYears, rangeOf(key));
    return h.median === null ? null : { bear: h.p25 as number, base: h.median, bull: h.p75 as number, info: { multiple_key: key, years: histYears, median: h.median, p25: h.p25, p75: h.p75, values: h.values } };
  };
  const H = (key: HistoryKey, label: string, metric: number | null, metricName: string, ev: boolean) =>
    [`Own ${label}`, apply(histMult(key), `Own ${label} history: ${historyStats(input.own_history?.[key], histYears, rangeOf(key)).reason}`, metric, metricName, ev)] as const;
  const histSpec = type === "financial" ? [H("pb", "P/B", fin(t.bvps), "book value per share", false), H("pe", "P/E", fin(t.eps_ttm), "trailing EPS", false)]
    : type === "reit" ? [H("p_ffo", "P/FFO", fin(t.ffo_per_share), "FFO per share", false), H("pb", "P/B", fin(t.bvps), "book value per share", false)]
    : type === "unprofitable_growth" ? [H("ev_sales", "EV/Sales", fin(t.sales_ttm), "revenue", true)]
    : midCycle ? [H("ev_ebitda", "7-year EV/EBITDA", fin(t.mid_cycle_ebitda), "mid-cycle EBITDA", true), H("pe", "7-year P/E", fin(t.mid_cycle_eps), "mid-cycle EPS", false)]
    : [H("ev_ebitda", "EV/EBITDA", fin(t.ebitda_ttm), "trailing EBITDA", true), H("pe", "P/E", fin(t.eps_ttm), "trailing EPS", false)];
  const own = blendOf(Object.fromEntries(histSpec));
  const histKeys: HistoryKey[] = type === "financial" ? ["pb", "pe"] : type === "reit" ? ["p_ffo", "pb"] : type === "unprofitable_growth" ? ["ev_sales"] : ["ev_ebitda", "pe"];
  const histCagr = classification.metrics.revenue_cagr;
  const histNotComparable = !midCycle && type !== "financial" && type !== "reit" && type !== "unprofitable_growth" && isNum(histCagr) && histCagr > RELATIVE.history_max_revenue_cagr;
  builders.own_history = { precheck: histNotComparable ? `Revenue grew ${((histCagr as number) * 100).toFixed(0)}% a year over the last 5 years, so past multiples were set on much smaller earnings and aren't comparable to today's; own-history multiples not used` : null, run: own.run, inputs: { years: histYears, basis: midCycle ? "through-cycle median multiple × mid-cycle earnings" : "median fiscal-year multiple × current trailing metric (trailing on both sides)",
    source: input.own_history_source ?? null, sub_methods: Object.fromEntries(histKeys.map(k => [k, histMult(k)?.info ?? null])),
    net_claims: netClaims, diluted_shares: shares, sub_method_notes: own.reasons } };
  builders.ev_sales = { run: apply(evSalesMult, fewPeers("ev_sales") + "; comps method dropped", fin(t.sales_ttm), "revenue", true), inputs: { target_sales_ttm: t.sales_ttm, basis: "trailing on both sides (forward revenue estimates not available on current data plan)",
    adjustment: evSalesMult?.info.adjustment ?? null, adjustment_note: evSalesMult?.info.adjustment_note ?? null, fit: evSalesMult?.info.fit ?? null, applied_multiple: evSalesMult?.base ?? null,
    target_revenue_growth: t.revenue_growth ?? null, target_ebit_margin: t.ebit_margin ?? null, net_claims: netClaims, diluted_shares: shares, ...peerInputs(stats.ev_sales) } };
  builders.pb = { run: equityComp("pb", fin(t.bvps), "book value per share"), inputs: { target_bvps: t.bvps, ...peerInputs(stats.pb) } };
  const epsForPe = midCycle ? fin(t.mid_cycle_eps) : fin(t.eps_ttm);
  builders.pe = { run: equityComp("pe_ttm", epsForPe, midCycle ? "mid-cycle EPS" : "trailing EPS"),
    inputs: { target_eps: epsForPe, target_eps_ttm: t.eps_ttm, eps_basis: midCycle ? "mid-cycle (lookback-average net margin × latest revenue ÷ diluted shares)" : "trailing twelve months", ...peerInputs(stats.pe_ttm) } };
  builders.p_ffo = { run: equityComp("p_ffo", fin(t.ffo_per_share), "FFO per share"), inputs: { target_ffo_per_share: t.ffo_per_share, ffo_definition: "Net income + D&A − gains on real-estate sales (audited SEC annual)", ...peerInputs(stats.p_ffo) } };

  const projectedLabel = projection?.parts.map(x=>x.label).join(" + ");
  if (projection) builders[projectedMethod] = {
    run: n => projection[n],
    inputs: { profile: projection.profile, basis: projectedLabel, peer_audit: projection.audit, forecast: projection.forecast,
      components: projection.parts.map(x=>({...x,value:x.base,weight:x.weight/projection.parts.reduce((a,b)=>a+b.weight,0)})),
      net_claims: netClaims, diluted_shares: shares }
  };
  const methods: MethodResult[] = (Object.entries(defaults) as [MethodId, number][]).map(([id, w]) => {
    const b = builders[id]!;
    const scenarios = { bear: null, base: null, bull: null } as Record<ScenarioName, number | null>;
    let reason: string | null = b.precheck ?? null;
    if (!reason) {
      for (const n of SCENARIO_NAMES) {
        try { const v = b.run(n); scenarios[n] = isNum(v) ? v : null; if (!isNum(v) && n === "base") reason = "Nonfinite value"; }
        catch (e) { if (n === "base") reason = e instanceof Error ? e.message : "Unavailable"; }
      }
      if (!reason && (scenarios.base as number) <= 0) reason = `Nonpositive per-share value (${(scenarios.base as number).toFixed(2)})`;
    }
    if (reason) for (const n of SCENARIO_NAMES) scenarios[n] = null;
    return { id, label: id===projectedMethod && projectedLabel ? projectedLabel : LABELS[id], status: reason ? "dropped" : w === 0 ? "cross_check" : "used", default_weight: w, weight: 0,
      value_per_share: reason ? null : scenarios.base, reason, inputs: b.inputs, scenarios, tv_pct: reason || !b.tv ? null : fin(b.tv("base")) };
  });
  // Sanity checks: a failing method is flagged (weight 0) with its reason; remaining weights re-normalize.
  const reportedCap = fin(input.reported_market_cap);
  const impliedCap = shares !== null ? price * shares : null;
  const capGap = reportedCap && impliedCap ? impliedCap / reportedCap - 1 : null;
  const capMismatch = capGap !== null && Math.abs(capGap) > SANITY.market_cap_mismatch;
  const shareMethods = new Set<MethodId>(["dcf_gordon", "dcf_exit", "ev_ebitda", "ev_sales", "relative_peers", "own_history"]);
  const sanity = { per_share_vs_price: SANITY.per_share_vs_price, dcf_tv_max: SANITY.dcf_tv_max, market_cap: { implied: impliedCap, reported: reportedCap, gap: capGap, limit: SANITY.market_cap_mismatch },
    forward_vs_trailing_eps: fwdRatio, pe_basis: peBasis, forward_vs_trailing_eps_max: SANITY.forward_vs_trailing_eps_max, multiple_ranges: SANITY.multiple_ranges };
  for (const m of methods) {
    if (m.status === "dropped" || m.value_per_share === null) continue;
    const ratio = m.value_per_share / price, flags: string[] = [];
    if (ratio > SANITY.per_share_vs_price[1] || ratio < SANITY.per_share_vs_price[0]) flags.push(`Per-share value ${ratio.toFixed(2)}× the current price (allowed ${SANITY.per_share_vs_price[0]}×–${SANITY.per_share_vs_price[1]}×)`);
    if ((m.id === "dcf_gordon" || m.id === "dcf_exit") && isNum(m.tv_pct) && m.tv_pct > SANITY.dcf_tv_max) flags.push(`Terminal value is ${(m.tv_pct * 100).toFixed(0)}% of EV (limit ${SANITY.dcf_tv_max * 100}%)`);
    if (capMismatch && shareMethods.has(m.id)) flags.push(`Price × audited diluted shares is ${((capGap as number) * 100).toFixed(0)}% off the reported market cap (limit ±${SANITY.market_cap_mismatch * 100}%): possible share-unit error`);
    if (flags.length) { m.status = "flagged"; m.flags = flags; m.reason = flags.join("; "); }
  }
  const available = new Set(methods.filter(m => m.status === "used").map(m => m.id));
  // A peer-first estimate needs support from current peer observations.
  if (!Array.from(available).some(id => RELATIVE_METHODS.includes(id) && id !== "own_history")) {
    for (const method of methods) {
      if (method.status !== "used") continue;
      method.status = "cross_check";
      method.reason = "No reliable peer method available to anchor fair value";
      available.delete(method.id);
    }
    warnings.push("No usable peer comparison. Standalone DCF and historical values are cross-checks only.");
  }
  const norm = normalizeWeights(defaults, available);
  for (const m of methods) m.weight = norm.weights[m.id] ?? 0;
  const dropped = methods.filter(m => (m.status === "dropped" || m.status === "flagged") && m.default_weight > 0);
  const renormalization_notes = dropped.map(m => `${m.label} ${m.status === "flagged" ? "flagged by a sanity check" : "dropped"} (${m.reason}); its ${(m.default_weight * 100).toFixed(0)}% default weight was re-allocated pro rata.`);

  const blend = (name: ScenarioName) => {
    let total = 0, weight = 0;
    for (const m of methods) {
      if (m.status !== "used" || m.weight <= 0) continue;
      const v = name === "base" ? m.value_per_share : m.scenarios[name] ?? m.value_per_share;
      if (v === null) continue;
      total += m.weight * v; weight += m.weight;
    }
    return weight > 0 ? total / weight : null;
  };
  const fair_value = blend("base");
  const upside = fair_value === null ? null : fair_value / price - 1;
  const scenarioAssumptions = (name: ScenarioName) => {
    const s = SCENARIOS[name];
    return { revenue_growth_shift: dcfRuns.base ? scenarioGrowthShift(s, dcfRuns.base.base_revenue_growth) : null, margin_factor: s.margin_factor,
      wacc_adjustment: s.wacc_adjustment, exit_multiple_factor: s.exit_multiple_factor, exit_multiple: exitBase === null ? null : exitBase * s.exit_multiple_factor,
      peer_multiple_percentile: s.peer_quantile, dcf_assumptions: dcfRuns[name]?.assumptions ?? null, dcf_error: dcfErrors[name] ?? null };
  };
  const scenarios = Object.fromEntries(SCENARIO_NAMES.map(n => {
    const value = blend(n);
    return [n, { value, move: value === null ? null : value / price - 1, probability: SCENARIO_PROBABILITIES[n], assumptions: scenarioAssumptions(n) }];
  })) as Record<ScenarioName, { value: number | null; move: number | null; probability: number; assumptions: ReturnType<typeof scenarioAssumptions> }>;
  const sv = SCENARIO_NAMES.map(n => scenarios[n].value);
  const probability_weighted_value = sv.every(isNum) ? SCENARIO_NAMES.reduce((s, n) => s + SCENARIO_PROBABILITIES[n] * (scenarios[n].value as number), 0) : null;
  if (sv.every(isNum) && !((sv[0] as number) <= (sv[1] as number) && (sv[1] as number) <= (sv[2] as number))) warnings.push("Scenario values are not ordered bear ≤ base ≤ bull; review method inputs.");

  // Confidence.
  const reasons: string[] = [];
  let level: 0 | 1 | 2 = 2; // 2 High, 1 Medium, 0 Low
  const lower = (to: 0 | 1, why: string) => { reasons.push(why); if (to < level) level = to; };
  const used = methods.filter(m => m.status === "used" && m.weight > 0 && m.value_per_share !== null);
  const values = used.map(m => m.value_per_share as number);
  const spread = fair_value && values.length >= 2 ? (Math.max(...values) - Math.min(...values)) / fair_value : null;
  const dcfUsed = used.filter(m => (m.id === "dcf_gordon" || m.id === "dcf_exit") && isNum(m.tv_pct));
  const dcfWeight = dcfUsed.reduce((s, m) => s + m.weight, 0);
  const tvPct = dcfWeight > 0 ? dcfUsed.reduce((s, m) => s + m.weight * (m.tv_pct as number), 0) / dcfWeight : null;
  if (fair_value === null) lower(0, "No valuation method had sufficient data.");
  if (norm.available_share < CONFIDENCE.completeness_low) lower(0, `Only ${(norm.available_share * 100).toFixed(0)}% of default method weight had data.`);
  else if (norm.available_share < CONFIDENCE.completeness_high) lower(1, `${(norm.available_share * 100).toFixed(0)}% of default method weight had data.`);
  if (used.some(m => m.id === "forward_exit") && used.some(m => m.id === "relative_peers") && useForwardPe && !dcfUsed.length)
    lower(1, "Both market methods depend on forward P/E and there is no independent DCF check.");
  if (values.length < 2 && fair_value !== null) lower(1, "Only one weighted method: no cross-method agreement check.");
  if (spread !== null && spread > CONFIDENCE.spread_low) lower(0, `Methods disagree widely: spread ${(spread * 100).toFixed(0)}% of fair value.`);
  else if (spread !== null && spread > CONFIDENCE.spread_medium) lower(1, `Methods disagree: spread ${(spread * 100).toFixed(0)}% of fair value.`);
  if (tvPct !== null && tvPct > CONFIDENCE.tv_low) lower(0, `Terminal value is ${(tvPct * 100).toFixed(0)}% of DCF enterprise value.`);
  else if (tvPct !== null && tvPct > CONFIDENCE.tv_medium) lower(1, `Terminal value is ${(tvPct * 100).toFixed(0)}% of DCF enterprise value.`);
  const wavg = (pred: (m: MethodResult) => boolean) => { const xs = used.filter(pred); const w = xs.reduce((s, m) => s + m.weight, 0); return w > 0 ? xs.reduce((s, m) => s + m.weight * (m.value_per_share as number), 0) / w : null; };
  const relativeValue = wavg(m => RELATIVE_METHODS.includes(m.id)), dcfValue = wavg(m => m.id === "dcf_gordon" || m.id === "dcf_exit");
  const relVsDcf = fair_value && relativeValue !== null && dcfValue !== null ? Math.abs(relativeValue - dcfValue) / fair_value : null;
  if (relVsDcf !== null && relVsDcf > CONFIDENCE.relative_vs_dcf_low) lower(0, `Relative valuation (${relativeValue!.toFixed(2)}) and DCF (${dcfValue!.toFixed(2)}) disagree by ${(relVsDcf * 100).toFixed(0)}% of fair value (limit ${CONFIDENCE.relative_vs_dcf_low * 100}%).`);
  const flagged = methods.filter(m => m.status === "flagged");
  const flaggedShare = flagged.reduce((s, m) => s + m.default_weight, 0);
  if (flagged.length) lower(flaggedShare >= 0.5 ? 0 : 1, `${flagged.length} method${flagged.length > 1 ? "s" : ""} failed a sanity check and got zero weight: ${flagged.map(m => m.label).join(", ")}.`);
  const rev = dcfRuns.base?.reverse_dcf ?? null;
  const reverseGap = rev && isNum(rev.implied_cagr_5y) ? rev.base_cagr_5y - rev.implied_cagr_5y : null;
  const reverse_dcf = rev ? { ...rev, gap_vs_base: reverseGap, gap_limit: SANITY.reverse_dcf_gap,
    flagged: reverseGap !== null && Math.abs(reverseGap) > SANITY.reverse_dcf_gap,
    expectation: isNum(rev.implied_cagr_5y) ? (Math.abs(rev.base_cagr_5y - rev.implied_cagr_5y) < 0.01 ? "in_line" : rev.base_cagr_5y > rev.implied_cagr_5y ? "above" : "below") : null,
    text: reverseDcfText(rev) } : null;
  if (reverse_dcf?.flagged) { lower(1, `Our base case differs from the market-implied growth by ${((reverseGap as number) * 100).toFixed(0)}pp (5-year revenue CAGR).`); warnings.push(`Reverse DCF: ${reverse_dcf.text}`); }
  if (CONFIDENCE.capped_low.includes(type)) lower(0, `Confidence capped at Low for ${type.replace(/_/g, " ")} companies.`);
  if (dcfRuns.base?.assumptions?.cost_of_debt_estimated) reasons.push("DCF cost of debt is an estimate (risk-free + 1%): current-year interest expense is not separately disclosed.");
  if (!reasons.length) reasons.push("Complete data, methods agree and terminal value share is moderate.");
  const confidenceLevel = (["Low", "Medium", "High"] as const)[level];

  const verdictLabel = verdictFor(upside);
  // The forward exit prices year-two earnings at the end of year one.
  // Reuse only an accepted method. Check this horizon independently of spot fair value.
  const exit = methods.find(m => m.id === (projection ? projectedMethod : "forward_exit") && m.status === "used" && m.weight > 0);
  const peerExit = projection && exit ? projection.exit : exit && g2 !== null && isNum(t.forward_eps) && fwdPeMult
    ? t.forward_eps * (1 + g2) * fwdPeMult.base : null;
  // At the target date, today's next twelve months have become trailing results.
  // Never apply a trailing multiple to year-two EBITDA or adjusted EPS.
  const historyExit = (() => {
    const ebitda = projection?.forecast.ebitda?.now;
    if (!projection || projectedMethod !== "relative_peers" || !exit || !isNum(peerExit) || peerExit <= 0 ||
        projection.basisConflict || !isNum(ebitda) || ebitda <= 0 || !shares || shares <= 0 ||
        netClaims === null || !isNum(histCagr) || histNotComparable ||
        !methods.some(m => m.id === "own_history" && m.status === "used")) return null;
    const h = historyStats(input.own_history?.ev_ebitda, histYears, ranges.ev_ebitda);
    if (!isNum(h.median)) return null;
    const dates = h.values.map(x => Date.parse(x.period));
    const age = (Date.parse(input.as_of) - dates[0]) / 86400000;
    if (!Number.isFinite(age) || age < 0 || age > PROJECTED.historyMaxAgeDays ||
        dates.some((date,i) => {
          const gap = (dates[i-1] - date) / 86400000;
          return i > 0 && !(gap >= PROJECTED.minDays && gap <= PROJECTED.maxDays);
        })) return null;
    const implied = (ebitda * h.median - netClaims) / shares;
    if (!isNum(implied) || implied <= 0 || Math.abs(implied / peerExit - 1) > REVIEW.max_gap) return null;
    return implied;
  })();
  const candidate = historyExit !== null && isNum(peerExit)
    ? peerExit * (1 - PROJECTED.history) + historyExit * PROJECTED.history : peerExit;
  const consensus = input.analyst.targets?.mean;
  const exits=projection?.parts.map(x=>x.exit)??[];
  const coverage=input.analyst.targets;
  const corroborated=exits.length>=2 && Math.max(...exits)/Math.min(...exits)-1<=PROJECTED.maxComponentGap
    && isNum(consensus) && consensus>0 && isNum(candidate) && (Math.abs(candidate/consensus-1)<=PROJECTED.corroborationGap ||
      (isNum(coverage?.low)&&isNum(coverage?.high)&&candidate>=coverage.low&&candidate<=coverage.high))
    && (input.analyst.targets?.count??0)>=PROJECTED.minCoverage;
  const peer_target_12m = fair_value !== null && !capMismatch && isNum(candidate) && candidate > 0
    && (Math.abs(candidate / price - 1) <= REVIEW.max_gap || corroborated)
    && (!isNum(consensus) || consensus <= 0 || Math.abs(candidate / consensus - 1) <= REVIEW.max_gap)
    ? candidate : null;
  const peer_target_reason = peer_target_12m !== null ? null
    : capMismatch ? "Share count and market capitalization need reconciliation."
    : !exit ? (type === "financial" || type === "reit" || midCycle
      ? "This valuation uses a sector-specific method without a forward earnings target."
      : "The forward earnings method did not qualify. Check the available peer and earnings data.")
    : fair_value === null || !isNum(candidate) || candidate <= 0 ? "Insufficient data for a positive estimate."
    : Math.abs(candidate / price - 1) > REVIEW.max_gap ? "The estimate exceeds the allowed move from the current price and is withheld for review."
    : "The estimate differs too far from analyst consensus and is withheld for review.";
  // Re-run selection and outlier filtering on the same forecast snapshot.
  // Measure only the forward peer stage, before history or publication gates.
  const sensitivity = peer_target_12m !== null && projection
    ? projection.trialPeers.map(ticker => {
        const trial = project({...input, peers: input.peers.filter(p => p.ticker !== ticker)}, type, peerStats);
        return { ticker, change: trial ? trial.exit / projection.exit - 1 : null };
      }) : [];
  const rec = input.analyst.recommendation;
  const recTotal = rec ? rec.strong_buy + rec.buy + rec.hold + rec.sell + rec.strong_sell : 0;
  const result = {
    engine_version: MODEL_VERSION, target_revision: TARGET_REVISION, peer_target_reason,
    balanced_12m: balancedTarget(peer_target_12m, price, input.analyst, input.as_of, input.sic),
    analyst_score: opinionScore(rec, input.as_of),
    peer_omissions: sensitivity,
    target_stability: sensitivity.length ? {
      trials: sensitivity.length,
      failed: sensitivity.filter(x => x.change === null).length,
      max_change: sensitivity.reduce<number | null>((m,x) => x.change === null ? m : Math.max(m ?? 0, Math.abs(x.change)), null),
    } : null,
    target_steps: peer_target_12m !== null && projection && isNum(projection.unchanged) && projection.unchanged > 0
      ? { unchanged: projection.unchanged, peers: projection.exit } : null,
    target_history_weight: historyExit!==null && peer_target_12m!==null ? PROJECTED.history : 0,
    target_peers: projection?.parts.map(x=>({label:x.label,tickers:x.tickers}))??[],
    earnings_basis_conflict:projection?.basisConflict??false,
    target_basis: projectedLabel??null, large_move:peer_target_12m!==null && Math.abs(peer_target_12m/price-1)>REVIEW.max_gap, ticker: input.ticker, company_name: input.company_name, as_of: input.as_of,
    price: { value: price, as_of: input.price_as_of, source: input.price_source },
    classification: { ...classification, sic_description: input.sic_description },
    weights: { defaults, normalized: norm.weights, available_share: norm.available_share, renormalization_notes },
    methods, fair_value, peer_target_12m, upside, scenarios, probability_weighted_value, probability_weights: SCENARIO_PROBABILITIES,
    verdict: { label: verdictLabel, upside, confidence: confidenceLevel,
      text: verdictLabel === "Insufficient data" ? "Insufficient data" : `${verdictLabel} · ${confidenceLevel} confidence`, thresholds: VERDICT },
    confidence: { level: confidenceLevel, reasons, metrics: { data_completeness: norm.available_share, method_spread: spread, dcf_terminal_value_share: tvPct, relative_value: relativeValue, dcf_value: dcfValue, relative_vs_dcf: relVsDcf } },
    risk: riskLabel(fin(input.beta), fin(input.volatility_1y)),
    analyst: {
      recommendation: rec ? { ...rec, total: recTotal } : null,
      targets: input.analyst.targets,
      targets_reason: input.analyst.targets ? null : input.analyst.targets_reason ?? ANALYST_TARGETS_UNAVAILABLE,
      source: input.analyst.source,
    },
    dcf_model: dcfRuns.base?.model ?? null, reverse_dcf, sanity, review: reviewFor(fair_value, price, reportedCap ?? impliedCap, input.analyst.targets?.mean ?? null),
    equity_risk_premium: input.equity_risk_premium ?? null,
    flags: [...flagged.map(m => `${m.label}: ${m.reason}`), ...(reverse_dcf?.flagged ? [`Reverse DCF gap ${((reverseGap as number) * 100).toFixed(0)}pp`] : []), ...(capMismatch ? [`Market cap mismatch ${((capGap as number) * 100).toFixed(0)}%`] : [])],
    peers: { tickers: input.peers.map(p => p.ticker), notes: input.peer_notes ?? [], ...(input.peer_selection ?? {}) },
    target_inputs: { ...input.target, diluted_shares: shares, net_claims: netClaims, net_claims_detail: input.net_claims_detail ?? null, sources: input.target_inputs_source ?? {} },
    warnings, data_sources: input.data_sources,
  };
  assertNoNonFinite(result);
  return result;
}
export type ValuationResult = ReturnType<typeof buildValuation>;

/** Plain-English reverse DCF: what growth the price implies and whether our base case is above or below it. */
export function reverseDcfText(rev: ReverseDcf) {
  if (!isNum(rev.implied_cagr_5y)) return rev.note;
  const imp = (rev.implied_cagr_5y * 100).toFixed(1), base = (rev.base_cagr_5y * 100).toFixed(1), gap = rev.base_cagr_5y - rev.implied_cagr_5y;
  const cmp = Math.abs(gap) < 0.01 ? "in line with what the market expects" : gap > 0 ? "above what the market expects (we are more optimistic than the price)" : "below what the market expects (the price assumes more growth than we do)";
  return `Today's price implies about ${imp}% annual revenue growth for 5 years. Our base case assumes ${base}%, which is ${cmp}.`;
}

/**
 * Needs-review gate: a company over REVIEW.min_market_cap whose fair value is more than REVIEW.max_gap away from the price
 * AND from the analyst consensus target (when available) is held for admin review; the public sees "Valuation under review".
 */
export function reviewFor(fair_value: number | null, price: number, market_cap: number | null, consensus: number | null) {
  const priceGap = fair_value !== null ? fair_value / price - 1 : null;
  const consensusGap = fair_value !== null && isNum(consensus) && consensus > 0 ? fair_value / consensus - 1 : null;
  const large = isNum(market_cap) && market_cap >= REVIEW.min_market_cap;
  const required = large && priceGap !== null && Math.abs(priceGap) > REVIEW.max_gap && (consensusGap === null || Math.abs(consensusGap) > REVIEW.max_gap);
  return { required, price_gap: priceGap, consensus_gap: consensusGap, consensus_available: consensusGap !== null, market_cap, thresholds: REVIEW,
    reason: required ? `Fair value is ${(priceGap! * 100).toFixed(0)}% from the price${consensusGap !== null ? ` and ${(consensusGap * 100).toFixed(0)}% from the analyst consensus` : " (analyst consensus not available on current data plan)"} for a company over $${REVIEW.min_market_cap / 1e9}B.` : null };
}


export function assertNoNonFinite(value: unknown, path = "result"): void {
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`Valuation produced a non-finite ${path}.`);
  if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) assertNoNonFinite(v, `${path}.${k}`);
}
