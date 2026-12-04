import { ANALYST_TARGETS_UNAVAILABLE, CONFIDENCE, DEFAULT_WEIGHTS, PEERS, RISK, SCENARIOS, SCENARIO_PROBABILITIES, VERDICT,
  type CompanyType, type MethodId, type ScenarioName, type ScenarioSpec } from "./config.ts";
import { classifyWithHysteresis, type Classification, type YearRow } from "./classify.ts";
import { SANITY } from "./config.ts";
import { isNum, quantile } from "./stats.ts";

export interface PeerMetrics {
  ticker: string; market_cap: number | null;
  pe_ttm?: number | null; forward_pe?: number | null; pb?: number | null; ev_ebitda?: number | null; ev_sales?: number | null; p_ffo?: number | null;
  finnhub_beta?: number | null; debt_to_equity_market?: number | null; enterprise_value?: number | null;
}
export interface ReverseDcf { implied_start_growth: number | null; implied_cagr_5y: number | null; base_cagr_5y: number; price: number; wacc: number; ebit_margin: number; forecast_years: number; note: string }
export type PeerMultipleKey = "pe_ttm" | "forward_pe" | "pb" | "ev_ebitda" | "ev_sales" | "p_ffo";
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
  recommendation: { period: string; strong_buy: number; buy: number; hold: number; sell: number; strong_sell: number } | null;
  targets: { mean: number; high: number | null; low: number | null; count: number | null } | null;
  targets_reason?: string | null; source: string;
}
export interface ValuationInput {
  /** Stored classification from the previous valuation (hysteresis). */
  previous_classification?: CompanyType | null;
  ticker: string; company_name: string | null; as_of: string;
  price: number; price_as_of: string | null; price_source: string;
  sic: number | null; sic_description: string | null; years: YearRow[];
  diluted_shares: number | null;
  /** Debt + preferred + NCI − cash − investments (dollars) for EV → equity; null when the audited bridge is unavailable. */
  net_claims: number | null; net_claims_detail?: Record<string, unknown>;
  target: { eps_ttm: number | null; forward_eps: number | null; bvps: number | null; ebitda_ttm: number | null; sales_ttm: number | null;
    ffo_per_share: number | null; mid_cycle_ebitda: number | null; mid_cycle_eps?: number | null };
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
};
const SCENARIO_NAMES: ScenarioName[] = ["bear", "base", "bull"];
const fin = (v: unknown): number | null => isNum(v) ? v : null;

export interface PeerStats { key: PeerMultipleKey; values: { ticker: string; multiple: number; included: boolean; reason: string | null }[]; used: number[]; median: number | null; p25: number | null; p75: number | null }
/** Positive finite multiples, Tukey 1.5×IQR outlier removal, median not mean. */
export function peerStats(peers: PeerMetrics[], key: PeerMultipleKey): PeerStats {
  const raw = peers.flatMap(p => { const m = p[key]; return isNum(m) ? [{ ticker: p.ticker, multiple: m }] : []; });
  const range = SANITY.multiple_ranges[key];
  const implausible = (m: number) => range !== undefined && m > 0 && (m < range[0] || m > range[1]);
  const positive = raw.filter(r => r.multiple > 0 && !implausible(r.multiple));
  let lo = -Infinity, hi = Infinity;
  if (positive.length >= PEERS.iqr_min_count) {
    const q1 = quantile(positive.map(r => r.multiple), 0.25) as number, q3 = quantile(positive.map(r => r.multiple), 0.75) as number;
    lo = q1 - PEERS.iqr_k * (q3 - q1); hi = q3 + PEERS.iqr_k * (q3 - q1);
  }
  const values = raw.map(r => {
    const reason = r.multiple <= 0 ? "Nonpositive multiple" : implausible(r.multiple) ? `Implausible ${key} ${r.multiple.toFixed(1)}× (plausible ${range![0]}–${range![1]}×), excluded before outlier removal` : r.multiple < lo || r.multiple > hi ? `Outlier outside ${PEERS.iqr_k}× IQR fences` : null;
    return { ...r, included: reason === null, reason };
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
  const defaults = DEFAULT_WEIGHTS[type];
  const shares = fin(input.diluted_shares), netClaims = fin(input.net_claims), price = input.price;
  const t = input.target;
  const stats = Object.fromEntries((["pe_ttm", "forward_pe", "pb", "ev_ebitda", "ev_sales", "p_ffo"] as PeerMultipleKey[]).map(k => [k, peerStats(input.peers, k)])) as Record<PeerMultipleKey, PeerStats>;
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
  const exitBase = stats.ev_ebitda.median;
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
          two_stage: twoStage, base_growth_override: midCycle || twoStage ? classification.metrics.revenue_cagr : null, reverse: name === "base" });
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
    tv: n => dcfRuns[n]?.exit_tv_pct ?? null, inputs: { exit_multiple_base: exitBase, exit_multiple_source: "peer median EV/EBITDA", mid_cycle_margins: midCycle, peer_ev_ebitda: peerInputs(stats.ev_ebitda) } };
  const pe = blendOf({ "P/E": equityComp("pe_ttm", t.eps_ttm, "trailing EPS"), "EV/EBITDA": evComp("ev_ebitda", t.ebitda_ttm, "EBITDA") });
  builders.peer_comps = { run: pe.run, inputs: { target_eps_ttm: t.eps_ttm, target_ebitda_ttm: t.ebitda_ttm, net_claims: netClaims, diluted_shares: shares,
    sub_methods: { pe: peerInputs(stats.pe_ttm), ev_ebitda: peerInputs(stats.ev_ebitda) }, sub_method_notes: pe.reasons } };
  const fwdRatio = isNum(t.forward_eps) && isNum(t.eps_ttm) && t.eps_ttm > 0 ? t.forward_eps / t.eps_ttm : null;
  const fwdPe = fwdRatio !== null && fwdRatio > SANITY.forward_vs_trailing_eps_max
    ? () => { throw new Error(`Forward EPS is ${fwdRatio.toFixed(1)}× trailing EPS (limit ${SANITY.forward_vs_trailing_eps_max}×); forward P/E not used`); }
    : equityComp("forward_pe", t.forward_eps, "forward EPS");
  const fwd = blendOf({ "Forward P/E": fwdPe, "EV/EBITDA (trailing; forward EBITDA estimates not available on current data plan)": evComp("ev_ebitda", t.ebitda_ttm, "EBITDA") });
  builders.forward_multiples = { run: fwd.run, inputs: { target_forward_eps: t.forward_eps, target_ebitda_ttm: t.ebitda_ttm, net_claims: netClaims, diluted_shares: shares,
    sub_methods: { forward_pe: peerInputs(stats.forward_pe), ev_ebitda: peerInputs(stats.ev_ebitda) }, sub_method_notes: fwd.reasons } };
  const ebitdaForComps = midCycle ? fin(t.mid_cycle_ebitda) : fin(t.ebitda_ttm);
  builders.ev_ebitda = { run: evComp("ev_ebitda", ebitdaForComps, midCycle ? "mid-cycle EBITDA" : "EBITDA"),
    inputs: { target_ebitda: ebitdaForComps, ebitda_basis: midCycle ? "mid-cycle (lookback-average EBIT margin × latest revenue + latest D&A)" : "trailing twelve months", net_claims: netClaims, diluted_shares: shares, ...peerInputs(stats.ev_ebitda) } };
  builders.ev_sales = { run: evComp("ev_sales", fin(t.sales_ttm), "revenue"), inputs: { target_sales_ttm: t.sales_ttm, basis: "trailing (forward revenue estimates not available on current data plan)", net_claims: netClaims, diluted_shares: shares, ...peerInputs(stats.ev_sales) } };
  builders.pb = { run: equityComp("pb", fin(t.bvps), "book value per share"), inputs: { target_bvps: t.bvps, ...peerInputs(stats.pb) } };
  const epsForPe = midCycle ? fin(t.mid_cycle_eps) : fin(t.eps_ttm);
  builders.pe = { run: equityComp("pe_ttm", epsForPe, midCycle ? "mid-cycle EPS" : "trailing EPS"),
    inputs: { target_eps: epsForPe, target_eps_ttm: t.eps_ttm, eps_basis: midCycle ? "mid-cycle (lookback-average net margin × latest revenue ÷ diluted shares)" : "trailing twelve months", ...peerInputs(stats.pe_ttm) } };
  builders.p_ffo = { run: equityComp("p_ffo", fin(t.ffo_per_share), "FFO per share"), inputs: { target_ffo_per_share: t.ffo_per_share, ffo_definition: "Net income + D&A − gains on real-estate sales (audited SEC annual)", ...peerInputs(stats.p_ffo) } };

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
    return { id, label: LABELS[id], status: reason ? "dropped" : w === 0 ? "cross_check" : "used", default_weight: w, weight: 0,
      value_per_share: reason ? null : scenarios.base, reason, inputs: b.inputs, scenarios, tv_pct: reason || !b.tv ? null : fin(b.tv("base")) };
  });
  // Sanity checks: a failing method is flagged (weight 0) with its reason; remaining weights re-normalize.
  const reportedCap = fin(input.reported_market_cap);
  const impliedCap = shares !== null ? price * shares : null;
  const capGap = reportedCap && impliedCap ? impliedCap / reportedCap - 1 : null;
  const capMismatch = capGap !== null && Math.abs(capGap) > SANITY.market_cap_mismatch;
  const shareMethods = new Set<MethodId>(["dcf_gordon", "dcf_exit", "ev_ebitda", "ev_sales", "peer_comps", "forward_multiples"]);
  const sanity = { per_share_vs_price: SANITY.per_share_vs_price, dcf_tv_max: SANITY.dcf_tv_max, market_cap: { implied: impliedCap, reported: reportedCap, gap: capGap, limit: SANITY.market_cap_mismatch },
    forward_vs_trailing_eps: fwdRatio, forward_vs_trailing_eps_max: SANITY.forward_vs_trailing_eps_max, multiple_ranges: SANITY.multiple_ranges };
  for (const m of methods) {
    if (m.status === "dropped" || m.value_per_share === null) continue;
    const ratio = m.value_per_share / price, flags: string[] = [];
    if (ratio > SANITY.per_share_vs_price[1] || ratio < SANITY.per_share_vs_price[0]) flags.push(`Per-share value ${ratio.toFixed(2)}× the current price (allowed ${SANITY.per_share_vs_price[0]}×–${SANITY.per_share_vs_price[1]}×)`);
    if ((m.id === "dcf_gordon" || m.id === "dcf_exit") && isNum(m.tv_pct) && m.tv_pct > SANITY.dcf_tv_max) flags.push(`Terminal value is ${(m.tv_pct * 100).toFixed(0)}% of EV (limit ${SANITY.dcf_tv_max * 100}%)`);
    if (capMismatch && shareMethods.has(m.id)) flags.push(`Price × audited diluted shares is ${((capGap as number) * 100).toFixed(0)}% off the reported market cap (limit ±${SANITY.market_cap_mismatch * 100}%): possible share-unit error`);
    if (flags.length) { m.status = "flagged"; m.flags = flags; m.reason = flags.join("; "); }
  }
  const available = new Set(methods.filter(m => m.status === "used").map(m => m.id));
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
  if (values.length < 2 && fair_value !== null) lower(1, "Only one weighted method: no cross-method agreement check.");
  if (spread !== null && spread > CONFIDENCE.spread_low) lower(0, `Methods disagree widely: spread ${(spread * 100).toFixed(0)}% of fair value.`);
  else if (spread !== null && spread > CONFIDENCE.spread_medium) lower(1, `Methods disagree: spread ${(spread * 100).toFixed(0)}% of fair value.`);
  if (tvPct !== null && tvPct > CONFIDENCE.tv_low) lower(0, `Terminal value is ${(tvPct * 100).toFixed(0)}% of DCF enterprise value.`);
  else if (tvPct !== null && tvPct > CONFIDENCE.tv_medium) lower(1, `Terminal value is ${(tvPct * 100).toFixed(0)}% of DCF enterprise value.`);
  const flagged = methods.filter(m => m.status === "flagged");
  const flaggedShare = flagged.reduce((s, m) => s + m.default_weight, 0);
  if (flagged.length) lower(flaggedShare >= 0.5 ? 0 : 1, `${flagged.length} method${flagged.length > 1 ? "s" : ""} failed a sanity check and got zero weight: ${flagged.map(m => m.label).join(", ")}.`);
  const rev = dcfRuns.base?.reverse_dcf ?? null;
  const reverseGap = rev && isNum(rev.implied_cagr_5y) ? rev.base_cagr_5y - rev.implied_cagr_5y : null;
  const reverse_dcf = rev ? { ...rev, gap_vs_base: reverseGap, gap_limit: SANITY.reverse_dcf_gap,
    flagged: reverseGap !== null && Math.abs(reverseGap) > SANITY.reverse_dcf_gap,
    text: isNum(rev.implied_cagr_5y) ? `The market price implies ${(rev.implied_cagr_5y * 100).toFixed(1)}% annual revenue growth for 5 years (our base case: ${(rev.base_cagr_5y * 100).toFixed(1)}%).` : rev.note } : null;
  if (reverse_dcf?.flagged) { lower(1, `Our base case differs from the market-implied growth by ${((reverseGap as number) * 100).toFixed(0)}pp (5-year revenue CAGR).`); warnings.push(`Reverse DCF: ${reverse_dcf.text}`); }
  if (CONFIDENCE.capped_low.includes(type)) lower(0, `Confidence capped at Low for ${type.replace(/_/g, " ")} companies.`);
  if (dcfRuns.base?.assumptions?.cost_of_debt_estimated) reasons.push("DCF cost of debt is an estimate (risk-free + 1%): current-year interest expense is not separately disclosed.");
  if (!reasons.length) reasons.push("Complete data, methods agree and terminal value share is moderate.");
  const confidenceLevel = (["Low", "Medium", "High"] as const)[level];

  const verdictLabel = verdictFor(upside);
  const rec = input.analyst.recommendation;
  const recTotal = rec ? rec.strong_buy + rec.buy + rec.hold + rec.sell + rec.strong_sell : 0;
  const result = {
    engine_version: "valuation-v2.6", ticker: input.ticker, company_name: input.company_name, as_of: input.as_of,
    price: { value: price, as_of: input.price_as_of, source: input.price_source },
    classification: { ...classification, sic_description: input.sic_description },
    weights: { defaults, normalized: norm.weights, available_share: norm.available_share, renormalization_notes },
    methods, fair_value, upside, scenarios, probability_weighted_value, probability_weights: SCENARIO_PROBABILITIES,
    verdict: { label: verdictLabel, upside, confidence: confidenceLevel,
      text: verdictLabel === "Insufficient data" ? "Insufficient data" : `${verdictLabel} · ${confidenceLevel} confidence`, thresholds: VERDICT },
    confidence: { level: confidenceLevel, reasons, metrics: { data_completeness: norm.available_share, method_spread: spread, dcf_terminal_value_share: tvPct } },
    risk: riskLabel(fin(input.beta), fin(input.volatility_1y)),
    analyst: {
      recommendation: rec ? { ...rec, total: recTotal } : null,
      targets: input.analyst.targets,
      targets_reason: input.analyst.targets ? null : input.analyst.targets_reason ?? ANALYST_TARGETS_UNAVAILABLE,
      source: input.analyst.source,
    },
    dcf_model: dcfRuns.base?.model ?? null, reverse_dcf, sanity,
    flags: [...flagged.map(m => `${m.label}: ${m.reason}`), ...(reverse_dcf?.flagged ? [`Reverse DCF gap ${((reverseGap as number) * 100).toFixed(0)}pp`] : []), ...(capMismatch ? [`Market cap mismatch ${((capGap as number) * 100).toFixed(0)}%`] : [])],
    peers: { tickers: input.peers.map(p => p.ticker), notes: input.peer_notes ?? [], ...(input.peer_selection ?? {}) },
    target_inputs: { ...input.target, diluted_shares: shares, net_claims: netClaims, net_claims_detail: input.net_claims_detail ?? null, sources: input.target_inputs_source ?? {} },
    warnings, data_sources: input.data_sources,
  };
  assertNoNonFinite(result);
  return result;
}
export type ValuationResult = ReturnType<typeof buildValuation>;

export function assertNoNonFinite(value: unknown, path = "result"): void {
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`Valuation produced a non-finite ${path}.`);
  if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) assertNoNonFinite(v, `${path}.${k}`);
}
