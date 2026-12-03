// Pure: turns a ValuationResult into the exact, page-formatted facts an AI may cite.
// Formats mirror src/lib/format.ts so every number the AI copies also appears on the stock page.
type Num = number | null | undefined;
const ok = (v: Num): v is number => typeof v === "number" && Number.isFinite(v);
export const perShare = (v: Num) => ok(v) ? `${v < 0 ? "(" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${v < 0 ? ")" : ""}` : null;
export const pct = (v: Num, d = 1) => ok(v) ? `${(v * 100).toFixed(d)}%` : null;
export const signedPct = (v: Num, d = 1) => ok(v) ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(d)}%` : null;
export const multiple = (v: Num, d = 1) => ok(v) ? `${v.toFixed(d)}x` : null;

// deno-lint-ignore no-explicit-any
type V = Record<string, any>;
export const VERDICTS = ["Undervalued", "Fairly valued", "Overvalued"] as const;

export function valuationFacts(v: V) {
  const dcf = v.dcf_model;
  const gordon = (v.methods ?? []).find((m: V) => m.id === "dcf_gordon");
  const scen = (n: string) => {
    const s = v.scenarios?.[n] ?? {}, d = s.assumptions?.dcf_assumptions;
    return {
      value: perShare(s.value), move_vs_price: signedPct(s.move), probability: pct(s.probability, 0),
      assumptions: {
        ...(d ? { revenue_growth_year_1: pct(d.revenue_growth_rate), ebit_margin: pct(d.ebit_margin), wacc: pct(d.wacc, 2) } : {}),
        ...(ok(s.assumptions?.exit_multiple) ? { exit_multiple: multiple(s.assumptions.exit_multiple) } : {}),
        ...(ok(s.assumptions?.peer_multiple_percentile) ? { peer_multiple_percentile: pct(s.assumptions.peer_multiple_percentile, 0) } : {}),
      },
    };
  };
  const rec = v.analyst?.recommendation;
  return {
    ticker: v.ticker, company: v.company_name ?? v.ticker, valuation_as_of: v.as_of,
    current_price: perShare(v.price?.value), price_source: v.price?.source ?? null,
    classification: { type: v.classification?.type, rule: v.classification?.rule },
    verdict: v.verdict?.label, confidence: v.confidence?.level, confidence_reasons: v.confidence?.reasons ?? [],
    fair_value: perShare(v.fair_value), upside_vs_price: signedPct(v.upside),
    risk: { level: v.risk?.label ?? null, beta: ok(v.risk?.beta) ? v.risk.beta.toFixed(2) : null, reasons: v.risk?.reasons ?? [] },
    methods: (v.methods ?? []).map((m: V) => ({ name: m.label, status: m.status, weight: m.status === "used" ? pct(m.weight, 0) : null,
      value_per_share: perShare(m.value_per_share), dropped_reason: m.status === "dropped" ? m.reason : null })),
    dcf: dcf ? { wacc: pct(dcf.wacc_build?.wacc, 2), risk_free_rate: pct(v.risk_free_rate?.rate ?? dcf.wacc_build?.risk_free_rate, 2),
      risk_free_as_of: v.risk_free_rate?.as_of ?? null, terminal_growth: pct(dcf.terminal?.growth_rate, 1),
      terminal_value_share_of_ev: pct(gordon?.tv_pct) } : null,
    scenarios: { bear: scen("bear"), base: scen("base"), bull: scen("bull") },
    probability_weighted_value: perShare(v.probability_weighted_value),
    analyst: {
      recommendation_counts: rec ? { period: rec.period, most_positive: rec.strong_buy, positive: rec.buy, neutral: rec.hold, negative: rec.sell, most_negative: rec.strong_sell } : null,
      price_targets: v.analyst?.targets ? { mean: perShare(v.analyst.targets.mean), low: perShare(v.analyst.targets.low), high: perShare(v.analyst.targets.high) } : null,
      price_targets_note: v.analyst?.targets ? null : v.analyst?.targets_reason ?? null,
    },
    warnings: v.warnings ?? [],
  };
}

/** Short block for chat/portfolio prompts: the engine's verdict, fair value and confidence. */
export function valuationSummaryLine(v: V) {
  const f = valuationFacts(v);
  return `${f.ticker} (${f.company}) — ENGINE VALUATION as of ${f.valuation_as_of}: verdict ${f.verdict}; fair value ${f.fair_value ?? "unavailable"} vs current price ${f.current_price} (${f.upside_vs_price ?? "n/a"}); confidence ${f.confidence}; scenarios bear ${f.scenarios.bear.value} / base ${f.scenarios.base.value} / bull ${f.scenarios.bull.value}; probability-weighted ${f.probability_weighted_value}; risk ${f.risk.level ?? "n/a"}.`;
}
