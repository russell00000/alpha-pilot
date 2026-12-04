import { describe, expect, test } from "bun:test";
import { adjustMultiple, fitGrowthMargin, historyStats } from "./relative.ts";
import { parseDamodaranErp } from "./erp.ts";
import { buildValuation, reviewFor, reverseDcfText, type DcfRunner, type ValuationInput } from "./engine.ts";
import type { YearRow } from "./classify.ts";

const years = (revenues: number[], margins: number[], fcfs: number[]): YearRow[] =>
  revenues.map((revenue, i) => ({ fiscal_year: 2025 - i, period_end: `${2025 - i}-12-31`, revenue, ebit: revenue * margins[i], fcf: fcfs[i] }));
// Peers priced on growth: EV/EBITDA = 8 + 40 × growth (+ small margin term), R² ≈ 1.
const growthPeers = [0.02, 0.05, 0.08, 0.12, 0.2, 0.3, 0.4].map((g, i) => ({ ticker: `P${i}`, market_cap: 1, revenue_growth: g, ebit_margin: 0.2 + i * 0.01,
  ev_ebitda: 8 + 40 * g + 5 * (0.2 + i * 0.01), pe_ttm: 12 + 50 * g, forward_pe: 11 + 45 * g, ev_sales: 2 + 10 * g }));
const flatDcf = (v: number, tv = 0.7): DcfRunner => (p) => ({ gordon_per_share: v, gordon_tv_pct: tv, exit_per_share: p.exit_multiple === null ? null : v, exit_tv_pct: tv, wacc: 0.1, base_revenue_growth: 0.05, assumptions: {} });
const input = (over: Partial<ValuationInput> = {}): ValuationInput => ({
  ticker: "T", company_name: "T", as_of: "2026-12-03T00:00:00Z", price: 100, price_as_of: null, price_source: "t", sic: 3571, sic_description: null,
  years: years([1210, 1150, 1100, 1040, 1000], [0.3, 0.3, 0.31, 0.29, 0.3], [200, 190, 180, 170, 160]), diluted_shares: 10, net_claims: 0,
  target: { eps_ttm: 5, forward_eps: 5.5, bvps: 20, ebitda_ttm: 50, sales_ttm: 1210, ffo_per_share: null, mid_cycle_ebitda: 50, revenue_growth: 0.05, ebit_margin: 0.25 },
  peers: growthPeers, dcf: flatDcf(100), beta: 1, volatility_1y: 0.2, reported_market_cap: 1000,
  analyst: { recommendation: null, targets: null, targets_reason: null, source: "t" }, data_sources: [], ...over,
});

describe("growth/quality-adjusted peer multiples", () => {
  test("regression recovers coefficients", () => {
    const f = fitGrowthMargin(growthPeers.map(p => ({ y: p.ev_ebitda, growth: p.revenue_growth, margin: p.ebit_margin })))!;
    expect(f.growth_coef).toBeCloseTo(40, 6); expect(f.r2).toBeCloseTo(1, 9);
  });
  test("a 40% grower is not priced like a 5% grower", () => {
    const stats = { median: 12.8, p25: 10, p75: 16 };
    const rows = growthPeers.map(p => ({ multiple: p.ev_ebitda, growth: p.revenue_growth, margin: p.ebit_margin }));
    const slow = adjustMultiple(rows, { growth: 0.05, margin: 0.21 }, stats)!, fast = adjustMultiple(rows, { growth: 0.4, margin: 0.26 }, stats)!;
    expect(slow.basis).toBe("regression"); expect(fast.multiple).toBeGreaterThan(slow.multiple + 10);
    expect(slow.multiple).toBeCloseTo(8 + 40 * 0.05 + 5 * 0.21, 6);
  });
  test("fewer than 6 peers falls back to the plain median and says so", () => {
    const a = adjustMultiple(growthPeers.slice(0, 5).map(p => ({ multiple: p.ev_ebitda, growth: p.revenue_growth, margin: p.ebit_margin })), { growth: 0.4, margin: 0.3 }, { median: 11, p25: 10, p75: 12 })!;
    expect(a.basis).toBe("median"); expect(a.multiple).toBe(11); expect(a.reason).toContain("regression needs 6");
  });
  test("weak fit (R² < 0.3) falls back to the median", () => {
    const noisy = [10, 30, 12, 28, 11, 29, 13].map((m, i) => ({ multiple: m, growth: [0.1, 0.1, 0.2, 0.2, 0.3, 0.3, 0.15][i], margin: [0.2, 0.21, 0.2, 0.22, 0.2, 0.21, 0.23][i] }));
    const a = adjustMultiple(noisy, { growth: 0.3, margin: 0.2 }, { median: 13, p25: 11, p75: 28 })!;
    expect(a.basis).toBe("median"); expect(a.reason).toContain("weak");
  });
  test("predictions are clamped to the peer range", () => {
    const rows = growthPeers.map(p => ({ multiple: p.ev_ebitda, growth: p.revenue_growth, margin: p.ebit_margin }));
    const a = adjustMultiple(rows, { growth: 2, margin: 0.3 }, { median: 12.8, p25: 10, p75: 16 })!;
    expect(a.multiple).toBeCloseTo(Math.max(...rows.map(r => r.multiple)), 9);
  });
});

describe("own-history multiples", () => {
  test("median and 25th–75th percentile of the last 5 fiscal years", () => {
    const h = historyStats([30, 26, 27, 22, 19, 21, 26].map((v, i) => ({ period: `${2026 - i}-09-30`, v })), 5);
    expect(h.values.length).toBe(5); expect(h.median).toBe(26); expect(h.p25).toBe(22); expect(h.p75).toBe(27);
  });
  test("needs at least 3 usable years", () => { expect(historyStats([{ period: "2026-01-01", v: 10 }, { period: "2025-01-01", v: -3 }], 5).median).toBeNull(); });
});

describe("relative-first engine", () => {
  test("stable compounder weights (v4): peers + exit multiples carry fair value; own history and Gordon are cross-checks", () => {
    const own = { ev_ebitda: [20, 21, 22, 23, 24].map((v, i) => ({ period: `${2025 - i}-12-31`, v })), pe: [20, 20, 20, 20, 20].map((v, i) => ({ period: `${2025 - i}-12-31`, v })) };
    const r = buildValuation(input({ own_history: own }));
    expect(r.classification.type).toBe("stable_compounder");
    const w = Object.fromEntries(r.methods.map(m => [m.id, m.weight]));
    expect(w.own_history).toBe(0); expect(w.dcf_gordon).toBe(0);
    const used = r.methods.filter(m => m.weight > 0).map(m => m.id).sort();
    expect(used.every(id => ["relative_peers", "forward_exit", "dcf_exit"].includes(id))).toBe(true);
    expect(r.methods.reduce((s, m) => s + m.weight, 0)).toBeCloseTo(1, 9);
  });
  test("forward P/E is used only with forward on both sides; trailing EV multiples are labelled", () => {
    const r = buildValuation(input());
    const rel = r.methods.find(m => m.id === "relative_peers")!;
    expect(String(rel.inputs.pe_basis)).toContain("forward on both sides");
    const noFwdPeers = buildValuation(input({ peers: growthPeers.map(p => ({ ...p, forward_pe: null })) }));
    expect(String(noFwdPeers.methods.find(m => m.id === "relative_peers")!.inputs.pe_basis)).toContain("trailing on both sides");
    expect(JSON.stringify(rel.inputs.sub_methods)).toContain("forward EBITDA estimates not available");
  });
  test("relative vs DCF disagreement above 40% of fair value caps confidence at Low", () => {
    const r = buildValuation(input({ dcf: flatDcf(250) }));
    expect(r.confidence.level).toBe("Low");
    expect(r.confidence.reasons.join(" ")).toContain("disagree by");
  });
  test("high growth uses the 10-year two-stage DCF", () => {
    let twoStage: boolean | undefined;
    const spy: DcfRunner = (p) => { twoStage = p.two_stage; return flatDcf(100)(p); };
    buildValuation(input({ sic: 3674, years: years([2000, 1300, 900, 600, 400], [0.4, 0.35, 0.3, 0.3, 0.25], [500, 300, 200, 100, 50]), dcf: spy }));
    expect(twoStage).toBe(true);
  });
});

describe("needs review, reverse DCF text and ERP", () => {
  test("large cap far from price and consensus needs review; close to consensus does not", () => {
    expect(reviewFor(150, 100, 60e9, null).required).toBe(true);
    expect(reviewFor(150, 100, 60e9, 140).required).toBe(false);
    expect(reviewFor(150, 100, 60e9, 300).required).toBe(true);
    expect(reviewFor(150, 100, 40e9, null).required).toBe(false);
    expect(reviewFor(130, 100, 60e9, null).required).toBe(false);
  });
  test("reverse DCF says whether our base case is above or below the market", () => {
    const base = { implied_start_growth: 0.1, price: 100, wacc: 0.1, ebit_margin: 0.3, forecast_years: 10, note: "" };
    expect(reverseDcfText({ ...base, implied_cagr_5y: 0.12, base_cagr_5y: 0.06 })).toContain("below what the market expects");
    expect(reverseDcfText({ ...base, implied_cagr_5y: 0.04, base_cagr_5y: 0.08 })).toContain("above what the market expects");
  });
  test("parses Damodaran's implied ERP and date", () => {
    const html = `<p><strong>Implied ERP on December 1, 2026 </strong>= 4.62<span class="MsoNormal">% (Trailing 12 month`;
    expect(parseDamodaranErp(html)).toEqual({ rate: 0.0462, as_of: "2026-12-01" });
    expect(parseDamodaranErp("<p>nothing</p>")).toBeNull();
  });
});
