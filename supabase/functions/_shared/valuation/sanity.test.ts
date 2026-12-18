import { describe, expect, test } from "bun:test";
import { classifyCompany, type YearRow } from "./classify.ts";
import { buildValuation, peerStats, type DcfRunner, type ValuationInput } from "./engine.ts";
import { reverseDcf } from "./dcf-runner.ts";

const years = (revenues: number[], margins: number[], fcfs: number[]): YearRow[] =>
  revenues.map((revenue, i) => ({ fiscal_year: 2026 - i, period_end: `${2026 - i}-08-31`, revenue, ebit: revenue * margins[i], fcf: fcfs[i] }));
// Micron-like: boom year (+256%), volatile margins with a down-cycle.
// Ten annual years (memory down-cycles in FY2019–20 and FY2023), newest first.
const memory = years([133, 37.4, 25.1, 15.5, 30.8, 27.7, 21.4, 23.4, 30.4, 20.3], [0.75, 0.26, 0.05, -0.37, 0.32, 0.28, 0.18, 0.27, 0.49, 0.16], [59, 1, -1, -6, 3, 3, 2, 4, 9, 3]);
const dcf = (gordon: number, tv = 0.7): DcfRunner => (p) => ({ gordon_per_share: gordon, gordon_tv_pct: tv, exit_per_share: p.exit_multiple === null ? null : gordon, exit_tv_pct: tv,
  wacc: 0.1, base_revenue_growth: 0.05, assumptions: {} });
const peers = ["A", "B", "C", "D"].map((ticker, i) => ({ ticker, market_cap: 1, pe_ttm: 18 + i, forward_pe: 16 + i, ev_ebitda: 12 + i, ev_sales: 3 + i, pb: 3 }));
const input = (over: Partial<ValuationInput> = {}): ValuationInput => ({
  ticker: "T", company_name: "T", as_of: "2026-12-03T00:00:00Z", price: 100, price_as_of: null, price_source: "test", sic: 3571, sic_description: null,
  years: years([1210, 1150, 1100, 1040, 1000], [0.3, 0.3, 0.31, 0.29, 0.3], [200, 190, 180, 170, 160]), diluted_shares: 10, net_claims: 50,
  target: { eps_ttm: 5, forward_eps: 6, bvps: 20, ebitda_ttm: 80, sales_ttm: 1210, ffo_per_share: null, mid_cycle_ebitda: 75, mid_cycle_eps: 4 },
  peers, dcf: dcf(100), beta: 1, volatility_1y: 0.2, reported_market_cap: 1000,
  analyst: { recommendation: null, targets: null, targets_reason: null, source: "t" }, data_sources: [], ...over,
});

describe("classification precedence", () => {
  test("memory maker with repeated downturns and a boom year is cyclical, not high growth", () => {
    const c = classifyCompany(3674, memory);
    expect(c.type).toBe("cyclical");
    expect(c.checks.find(x => x.type === "high_growth")!.matched).toBe(true); // would have matched, but cyclical is evaluated first
  });
  test("steadily improving margins are not cyclical", () => {
    expect(classifyCompany(7372, years([2000, 1300, 900, 600, 400], [0.25, 0.18, 0.1, 0.02, -0.05], [500, 300, 200, 100, 50])).type).toBe("high_growth");
  });
  test("revenue down in 2 of the last 5 years is cyclical", () => {
    expect(classifyCompany(2000, years([110, 100, 105, 95, 100, 90], [0.2, 0.2, 0.2, 0.2, 0.2, 0.2], [1, 1, 1, 1, 1, 1])).type).toBe("cyclical");
  });
  test("cyclical P/E uses mid-cycle EPS, never trailing peak EPS", () => {
    const r = buildValuation(input({ sic: 3674, years: memory, target: { eps_ttm: 74, forward_eps: 150, bvps: 100, ebitda_ttm: 108, sales_ttm: 133, ffo_per_share: null, mid_cycle_ebitda: 36, mid_cycle_eps: 4 } }));
    const mid = peers.map((p, i) => ({ ...p, pe_mid: 10 + i, ev_ebitda_mid: 6 + i }));
    const m = buildValuation(input({ sic: 3674, years: memory, peers: mid, target: { eps_ttm: 74, forward_eps: 150, bvps: 100, ebitda_ttm: 108, sales_ttm: 133, ffo_per_share: null, mid_cycle_ebitda: 36, mid_cycle_eps: 4 } }));
    const rel = m.methods.find(x => x.id === "relative_peers")!;
    expect(String(rel.inputs.pe_basis)).toContain("mid-cycle");
    // P/E (mid-cycle EPS 4 × peers' 7-year median 11.5) and EV/EBITDA (mid-cycle 36 × 7.5) weighted 35/65.
    expect(rel.value_per_share).toBeCloseTo(0.35 * 4 * 11.5 + 0.65 * (36 * 7.5 - 50) / 10, 9);
  });
});

describe("sanity checks", () => {
  test("per-share value above 5× price is flagged with weight 0 and re-normalized", () => {
    const r = buildValuation(input({ dcf: dcf(600) }));
    const g = r.methods.find(m => m.id === "dcf_gordon")!;
    expect(g.status).toBe("flagged"); expect(g.weight).toBe(0); expect(g.reason).toContain("5×");
    expect(r.methods.filter(m => m.status === "used").reduce((s, m) => s + m.weight, 0)).toBeCloseTo(1, 9);
    expect(r.confidence.reasons.join(" ")).toContain("sanity check");
  });
  test("per-share value below 0.2× price is flagged", () => {
    expect(buildValuation(input({ dcf: dcf(15) })).methods.find(m => m.id === "dcf_gordon")!.status).toBe("flagged");
  });
  test("DCF terminal value above 85% of EV is flagged", () => {
    expect(buildValuation(input({ dcf: dcf(100, 0.9) })).methods.find(m => m.id === "dcf_gordon")!.reason).toContain("Terminal value is 90%");
  });
  test("implausible peer multiples are excluded before outlier removal", () => {
    const s = peerStats([...peers, { ticker: "X", market_cap: 1, ev_ebitda: 129 }, { ticker: "Y", market_cap: 1, ev_ebitda: 1.5 }], "ev_ebitda");
    expect(s.values.filter(v => !v.included).map(v => v.ticker)).toEqual(["X", "Y"]);
    expect(s.values.find(v => v.ticker === "X")!.reason).toContain("Implausible");
    expect(peerStats([{ ticker: "Z", market_cap: 1, pe_ttm: 81 }], "pe_ttm").values[0].included).toBe(false);
    expect(peerStats([{ ticker: "Z", market_cap: 1, ev_sales: 31 }], "ev_sales").values[0].included).toBe(false);
  });
  test("implied vs reported market cap off by more than 10% flags share-based methods", () => {
    const r = buildValuation(input({ reported_market_cap: 1000 * 1000 })); // thousands-vs-units bug
    expect(r.methods.find(m => m.id === "dcf_gordon")!.status).toBe("flagged");
    expect(r.flags.join(" ")).toContain("Market cap mismatch");
  });
  test("forward EPS more than 3× trailing blocks forward P/E", () => {
    const r = buildValuation(input({ sic: 3674, years: years([2000, 1300, 900, 600, 400], [0.4, 0.35, 0.3, 0.3, 0.25], [5, 3, 2, 1, 1]),
      target: { eps_ttm: 2, forward_eps: 7, bvps: 20, ebitda_ttm: 80, sales_ttm: 2000, ffo_per_share: null, mid_cycle_ebitda: 75 } }));
    const f = r.methods.find(m => m.id === "relative_peers")!;
    expect(String(f.inputs.pe_basis)).toContain("3.5× trailing");
    expect(String(f.inputs.pe_basis)).toContain("trailing on both sides");
  });
});

describe("reverse DCF", () => {
  test("solves the growth that makes value equal price", () => {
    // Value rises linearly with growth: v = 50 + 500 g → price 100 at g = 0.10.
    const r = reverseDcf((g) => ({ implied_share_price: 50 + 500 * g, g }), (x) => x.g, 100, { wacc: 0.1, ebit_margin: 0.3, forecast_years: 5, base_cagr_5y: 0.05 });
    expect(r.implied_cagr_5y!).toBeCloseTo(0.1, 5);
  });
  test("price outside the solvable range returns null with a note", () => {
    const r = reverseDcf(() => ({ implied_share_price: 10 }), () => 0, 100, { wacc: 0.1, ebit_margin: 0.3, forecast_years: 5, base_cagr_5y: 0.05 });
    expect(r.implied_cagr_5y).toBeNull(); expect(r.note).toContain("outside");
  });
});
