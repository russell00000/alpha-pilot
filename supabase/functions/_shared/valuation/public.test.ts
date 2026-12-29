import { expect, test } from "bun:test";
import { toPublicValuation } from "./public.ts";

const full = {
  ticker: "NVDA", as_of: "2026-12-01", price: { value: 180, as_of: null, source: "Finnhub" },
  classification: { type: "high_growth", rule: "revenue CAGR >= 20%", metrics: { revenue_cagr: 0.5, threshold: 0.2 } },
  weights: { defaults: { dcf_gordon: 0.15 }, normalized: { dcf_gordon: 0.15 }, available_share: 1, renormalization_notes: ["x"] },
  methods: [{ id: "ev_ebitda", label: "EV/EBITDA", status: "used", weight: 1, default_weight: 1, value_per_share: 200, reason: null, inputs: { peers: [{ ticker: "AMD", multiple: 40 }] }, scenarios: {}, tv_pct: 0.7 }],
  fair_value: 200, upside: 0.11,
  scenarios: { base: { value: 200, move: 0.11, probability: 0.5, assumptions: { exit_multiple: 20, margin_factor: 1, dcf_assumptions: { revenue_growth_rate: 0.3, ebit_margin: 0.6, wacc: 0.12, cost_of_debt: 0.05, beta: 1.9 } } } },
  verdict: { label: "Fairly valued", upside: 0.11, confidence: "Medium", text: "t", thresholds: { undervalued_min_upside: 0.15 } },
  confidence: { level: "Medium", reasons: [], metrics: { data_completeness: 1, method_spread: 0.2, dcf_terminal_value_share: 0.8 } },
  risk: { label: "High", beta: 1.9, volatility_1y: 0.5, reasons: ["Beta 1.9 above 1.5"] },
  dcf_model: { wacc_build: { wacc: 0.12 }, equity_bridge: { debt: { tag: "LongTermDebt" } } },
  reverse_dcf: { implied_cagr_5y: 0.4, base_cagr_5y: 0.3, wacc: 0.12, ebit_margin: 0.6, flagged: false, text: "t" },
  peers: { tickers: ["AMD"], notes: ["n"] }, risk_free_rate: { rate: 0.045 }, warnings: ["w"], analyst: { recommendation: null, targets: null },
};

test("public valuation keeps the outcome and headline assumptions", () => {
  const p = toPublicValuation(full);
  expect(p.fair_value).toBe(200);
  expect(p.verdict.label).toBe("Fairly valued");
  expect(p.methods[0].value_per_share).toBe(200);
  expect(p.scenarios.base.assumptions).toEqual({ exit_multiple: 20, dcf_assumptions: { revenue_growth_rate: 0.3, ebit_margin: 0.6, wacc: 0.12 } });
});

test("public valuation strips model internals", () => {
  const s = JSON.stringify(toPublicValuation(full));
  expect(toPublicValuation(full).dcf_model).toBeNull();
  for (const secret of ["LongTermDebt", "AMD\",\"multiple", "cost_of_debt", "threshold", "revenue CAGR >= 20%", "margin_factor", "dcf_terminal_value_share\":0.8", "Beta 1.9"]) expect(s).not.toContain(secret);
});

test("pending review hides the verdict and fair value from the public", () => {
  const p = toPublicValuation({ ...full, review: { required: true, status: "pending", reason: "x" } });
  expect(p.verdict.label).toBe("Valuation under review");
  expect(p.fair_value).toBeNull(); expect(p.methods).toEqual([]);
  expect(toPublicValuation({ ...full, review: { required: true, status: "approved" } }).verdict.label).toBe("Fairly valued");
});

import { heldForReview } from "./review-gate.ts";
test("review gate: held until an approval within 10% of the fair value exists", () => {
  expect(heldForReview(true, 150, null)).toBe(true);
  expect(heldForReview(true, 150, { status: "approved", approved_fair_value: 145 })).toBe(false);
  expect(heldForReview(true, 200, { status: "approved", approved_fair_value: 145 })).toBe(true);
  expect(heldForReview(false, 200, null)).toBe(false);
});

test("target steps expose only price outcomes for published targets", () => {
  const value = { ...full, peer_target_12m: 200, target_steps: { unchanged: 190, peers: 201, private: 42 } };
  const sensitive = { ...value, peer_omissions: [{ticker:"A"}], target_stability: {trials:5,failed:1,max_change:0.1} };
  expect(toPublicValuation(sensitive).peer_omissions).toBeUndefined();
  expect(toPublicValuation(sensitive).target_stability).toEqual(sensitive.target_stability);
  expect(toPublicValuation(value).target_steps).toEqual({ unchanged: 190, peers: 201 });
  expect(toPublicValuation({ ...value, peer_target_12m: null }).target_steps).toBeNull();
  expect(toPublicValuation({ ...value, review: { required: true, status: "pending" } }).target_steps).toBeUndefined();
  expect(toPublicValuation(full).target_steps).toBeNull();
});
