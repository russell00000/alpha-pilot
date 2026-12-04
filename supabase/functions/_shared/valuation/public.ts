// Public (non-admin) view of a ValuationResult: outcome, blend and headline scenario assumptions only.
// Model internals (DCF schedule, WACC build, equity bridge/SEC tags, sensitivities, per-peer multiples,
// classification thresholds and formula inputs) are stripped server-side so the network response never exposes them.
// deno-lint-ignore-file no-explicit-any
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);

export function toPublicValuation(full: Record<string, any>): Record<string, any> {
  const m = full.classification?.metrics ?? {};
  const scenarios = Object.fromEntries(Object.entries(full.scenarios ?? {}).map(([name, s]: [string, any]) => {
    const d = s?.assumptions?.dcf_assumptions;
    return [name, { value: s?.value ?? null, move: s?.move ?? null, probability: s?.probability ?? null,
      assumptions: {
        exit_multiple: num(s?.assumptions?.exit_multiple),
        dcf_assumptions: d ? { revenue_growth_rate: num(d.revenue_growth_rate), ebit_margin: num(d.ebit_margin), wacc: num(d.wacc) } : null,
      } }];
  }));
  return {
    ticker: full.ticker, company_name: full.company_name ?? null, as_of: full.as_of,
    price: full.price,
    classification: { type: full.classification?.type, rule: "", flags: full.classification?.flags ?? [], flags: full.classification?.flags ?? [], sic_description: full.classification?.sic_description ?? null,
      metrics: { revenue_cagr: num(m.revenue_cagr), latest_growth: num(m.latest_growth), margin_std: num(m.margin_std), years_used: num(m.years_used),
        latest_ebit: m.latest_ebit == null ? null : (m.latest_ebit > 0 ? 1 : -1) } },
    weights: { defaults: {}, normalized: full.weights?.normalized ?? {}, available_share: full.weights?.available_share ?? null, renormalization_notes: [] },
    methods: (full.methods ?? []).map((x: any) => ({ id: x.id, label: x.label, status: x.status, default_weight: x.default_weight, weight: x.weight,
      value_per_share: x.value_per_share ?? null, reason: x.status === "used" ? null : (x.status === "flagged" ? "Failed an internal sanity check, so it carries no weight." : "Not enough data for this method."),
      inputs: {}, scenarios: x.scenarios ?? {}, tv_pct: null })),
    fair_value: full.fair_value ?? null, upside: full.upside ?? null,
    scenarios, probability_weighted_value: full.probability_weighted_value ?? null, probability_weights: full.probability_weights ?? {},
    verdict: { label: full.verdict?.label, upside: full.verdict?.upside ?? null, confidence: full.verdict?.confidence, text: full.verdict?.text ?? "" },
    confidence: { level: full.confidence?.level, reasons: full.confidence?.reasons ?? [], metrics: {
      data_completeness: num(full.confidence?.metrics?.data_completeness) ?? 1, method_spread: num(full.confidence?.metrics?.method_spread), dcf_terminal_value_share: null } },
    risk: { label: full.risk?.label ?? null, beta: null, volatility_1y: null, reasons: [] },
    analyst: full.analyst,
    dcf_model: null,
    reverse_dcf: full.reverse_dcf?.implied_cagr_5y != null ? { implied_cagr_5y: full.reverse_dcf.implied_cagr_5y, base_cagr_5y: full.reverse_dcf.base_cagr_5y, flagged: !!full.reverse_dcf.flagged } : null,
    peers: { tickers: full.peers?.tickers ?? [], notes: [] },
    risk_free_rate: null,
    warnings: [],
    cache: full.cache ? { hit: full.cache.hit, as_of: full.cache.as_of } : undefined,
    model_private: true,
  };
}
