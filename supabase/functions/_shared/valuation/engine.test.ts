import { describe, expect, test } from "bun:test";
import { classifyCompany, type YearRow } from "./classify.ts";
import { companyPanelFull, selectPeers, type PeerCandidate } from "./peers.ts";
import { buildValuation, normalizeWeights, peerStats, verdictFor, type DcfRunner, type ValuationInput } from "./engine.ts";

// Newest first.
const years = (revenues: number[], margins: number[], fcfs: number[]): YearRow[] =>
  revenues.map((revenue, i) => ({ fiscal_year: 2025 - i, period_end: `${2025 - i}-12-31`, revenue, ebit: revenue * margins[i], fcf: fcfs[i] }));

describe("classification", () => {
  test("stable compounder", () => {
    const c = classifyCompany(3571, years([1210, 1150, 1100, 1040, 1000], [0.3, 0.3, 0.31, 0.29, 0.3], [200, 190, 180, 170, 160]));
    expect(c.type).toBe("stable_compounder");
    expect(c.metrics.revenue_cagr).toBeCloseTo((1210 / 1000) ** 0.25 - 1, 10);
  });
  test("high growth", () => {
    expect(classifyCompany(3674, years([2000, 1300, 900, 600, 400], [0.4, 0.35, 0.3, 0.3, 0.25], [500, 300, 200, 100, 50])).type).toBe("high_growth");
  });
  test("latest-year growth ≥ 25% alone triggers high growth", () => {
    expect(classifyCompany(3674, years([1300, 1000, 980, 960, 950], [0.2, 0.2, 0.2, 0.2, 0.2], [1, 1, 1, 1, 1])).type).toBe("high_growth");
  });
  test("unprofitable growth", () => {
    expect(classifyCompany(3711, years([500, 300, 200, 100, 50], [-0.2, -0.3, -0.4, -0.5, -0.6], [-100, -90, -80, -70, -60])).type).toBe("unprofitable_growth");
  });
  test("cyclical (margin volatility and revenue declines)", () => {
    const c = classifyCompany(1311, years([1000, 1200, 900, 1100, 800], [0.1, 0.25, 0.02, 0.2, 0.05], [50, 200, -10, 150, 20]));
    expect(c.type).toBe("cyclical");
    expect(c.metrics.revenue_decline_years).toBe(2);
  });
  test("bank by SIC", () => { expect(classifyCompany(6021, years([100, 95, 90, 85, 80], [0.3, 0.3, 0.3, 0.3, 0.3], [1, 1, 1, 1, 1])).type).toBe("financial"); });
  test("REIT by SIC 6798 (not financial)", () => { expect(classifyCompany(6798, years([100, 95, 90, 85, 80], [0.3, 0.3, 0.3, 0.3, 0.3], [1, 1, 1, 1, 1])).type).toBe("reit"); });
  test("mature fallback when no rule fires", () => {
    // Low growth but volatile growth std (>8pp) and stable margins.
    expect(classifyCompany(2000, years([1000, 900, 1000, 900, 1000].map((v, i) => v + i), [0.2, 0.21, 0.2, 0.21, 0.2], [1, 1, 1, 1, 1])).type).not.toBe("stable_compounder");
  });
});

describe("weights, peers and verdict", () => {
  test("missing method re-normalizes remaining weights", () => {
    const { weights, available_share } = normalizeWeights({ dcf_gordon: 0.5, peer_comps: 0.3, dcf_exit: 0.2 }, new Set(["dcf_gordon", "peer_comps"] as const));
    expect(weights.dcf_gordon).toBeCloseTo(0.625, 12);
    expect(weights.peer_comps).toBeCloseTo(0.375, 12);
    expect(weights.dcf_exit).toBe(0);
    expect(available_share).toBeCloseTo(0.8, 12);
  });
  test("peer median with 1.5×IQR outlier removal", () => {
    const s = peerStats([10, 11, 12, 13, 100].map((m, i) => ({ ticker: `P${i}`, market_cap: 1, pe_ttm: m })), "pe_ttm");
    expect(s.values.find(v => v.multiple === 100)?.included).toBe(false);
    expect(s.median).toBe(11.5);
  });
  test("verdict thresholds at ±15%", () => {
    expect(verdictFor(0.15)).toBe("Undervalued");
    expect(verdictFor(0.1499)).toBe("Fairly valued");
    expect(verdictFor(-0.1499)).toBe("Fairly valued");
    expect(verdictFor(-0.15)).toBe("Overvalued");
    expect(verdictFor(null)).toBe("Insufficient data");
  });
});

const fakeDcf: DcfRunner = (p) => {
  const g = 0.08 + p.revenue_growth_shift, wacc = 0.09 + p.wacc_adjustment;
  const gordon = 100 * p.margin_factor * (1 + g) / (wacc - 0.025) * 0.065;
  return { gordon_per_share: gordon, gordon_tv_pct: 0.7, exit_per_share: p.exit_multiple === null ? null : p.exit_multiple * 6 * p.margin_factor, exit_tv_pct: 0.72,
    wacc, base_revenue_growth: 0.08, assumptions: { revenue_growth_rate: g, wacc } };
};
const baseInput = (over: Partial<ValuationInput> = {}): ValuationInput => ({
  ticker: "TEST", company_name: "Test Co", as_of: "2026-12-03T00:00:00Z", price: 100, price_as_of: null, price_source: "test",
  sic: 3571, sic_description: null, years: years([1210, 1150, 1100, 1040, 1000], [0.3, 0.3, 0.31, 0.29, 0.3], [200, 190, 180, 170, 160]),
  diluted_shares: 10, net_claims: 50,
  target: { eps_ttm: 5, forward_eps: 6, bvps: 20, ebitda_ttm: 80, sales_ttm: 1210, ffo_per_share: null, mid_cycle_ebitda: 75 },
  peers: [{ ticker: "A", market_cap: 1, pe_ttm: 18, ev_ebitda: 12, pb: 3 }, { ticker: "B", market_cap: 1, pe_ttm: 22, ev_ebitda: 14, pb: 4 }, { ticker: "C", market_cap: 1, pe_ttm: 20, ev_ebitda: 13, pb: 5 }, { ticker: "D", market_cap: 1, pe_ttm: 20, ev_ebitda: 13, pb: 4 }],
  dcf: fakeDcf, beta: 1.1, volatility_1y: 0.3,
  analyst: { recommendation: null, targets: null, targets_reason: null, source: "test" }, data_sources: [], ...over,
});

describe("engine", () => {
  test("scenarios are ordered bear < base < bull and result has no NaN/Infinity", () => {
    const r = buildValuation(baseInput());
    expect(r.classification.type).toBe("stable_compounder");
    expect(r.scenarios.bear.value!).toBeLessThan(r.scenarios.base.value!);
    expect(r.scenarios.base.value!).toBeLessThan(r.scenarios.bull.value!);
    expect(r.fair_value).toBeCloseTo(r.scenarios.base.value!, 10);
    expect(r.probability_weighted_value).toBeCloseTo(0.25 * r.scenarios.bear.value! + 0.5 * r.scenarios.base.value! + 0.25 * r.scenarios.bull.value!, 10);
    expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/);
    expect(r.analyst.targets).toBeNull();
    expect(r.analyst.targets_reason).toBe("not available on current data plan");
  });
  test("a plausible standalone DCF cannot replace a missing peer anchor", () => {
    const peers = [11, 12, 13, 14].map((ev_ebitda, i) => ({ticker: "P" + i, market_cap: 1, ev_ebitda}));
    const r = buildValuation(baseInput({ peers, target: { ...baseInput().target, ebitda_ttm: null } }));
    expect(r.methods.find(m => m.id === "dcf_exit")!.status).toBe("cross_check");
    expect(r.fair_value).toBeNull();
  });
  test("a dropped DCF re-normalizes to comps with recorded reason", () => {
    const r = buildValuation(baseInput({ dcf: null, dcf_unavailable_reason: "Missing audited capex" }));
    const comps = r.methods.find(m => m.id === "relative_peers")!;
    expect(comps.weight).toBe(1); // own history has no series in this fixture
    expect(r.methods.find(m => m.id === "dcf_gordon")!.reason).toBe("Missing audited capex");
    // Gordon DCF and own history are zero-weight cross-checks (no re-allocation note); the exit-multiple DCF and the
    // forward exit (no peer forward P/E in this fixture) are the two weighted methods that dropped.
    expect(r.weights.renormalization_notes.length).toBe(2);
    // Peers alone still carry 70% of default weight (completeness 0.70), so confidence is lowered one step, to Medium.
    expect(r.confidence.level).toBe("Medium");
  });
  test("bank uses P/B and P/E plus own-history P/B and P/E, equity-direct", () => {
    const r = buildValuation(baseInput({ sic: 6021, dcf: null }));
    expect(r.methods.map(m => m.id).sort()).toEqual(["own_history", "pb", "pe"]);
    const pb = r.methods.find(m => m.id === "pb")!;
    expect(pb.value_per_share).toBe(4 * 20);
    expect(r.methods.find(m => m.id === "pe")!.value_per_share).toBe(20 * 5);
  });
  test("EV methods go through the equity bridge, never P/E on EBITDA", () => {
    const r = buildValuation(baseInput({ sic: 1311, years: years([1000, 1200, 900, 1100, 800], [0.1, 0.25, 0.02, 0.2, 0.05], [50, 200, -10, 150, 20]) }));
    expect(r.classification.type).toBe("cyclical");
    const peers = [12, 14, 13, 13].map((ev_ebitda_mid, i) => ({ ticker: `P${i}`, market_cap: 1, ev_ebitda_mid, ev_ebitda: 30 }));
    const c = buildValuation(baseInput({ sic: 1311, years: years([1000, 1200, 900, 1100, 800], [0.1, 0.25, 0.02, 0.2, 0.05], [50, 200, -10, 150, 20]), peers }));
    // Mid-cycle EBITDA (75) × peers' through-cycle EV/EBITDA median (13), never the peak trailing 30×.
    expect(c.methods.find(m => m.id === "relative_peers")!.value_per_share).toBeCloseTo((13 * 75 - 50) / 10, 10);
  });
  test("unprofitable growth is capped at Low confidence", () => {
    const r = buildValuation(baseInput({ sic: 3711, years: years([500, 300, 200, 100, 50], [-0.2, -0.3, -0.4, -0.5, -0.6], [-100, -90, -80, -70, -60]),
      peers: [{ ticker: "A", market_cap: 1, ev_sales: 3 }, { ticker: "B", market_cap: 1, ev_sales: 5 }, { ticker: "C", market_cap: 1, ev_sales: 4 }, { ticker: "D", market_cap: 1, ev_sales: 4.5 }] }));
    expect(r.methods.map(m => m.id)).toEqual(["ev_sales", "own_history"]);
    expect(r.confidence.level).toBe("Low");
  });
  test("no usable method yields Insufficient data without NaN", () => {
    const r = buildValuation(baseInput({ sic: 6798, peers: [], target: { eps_ttm: null, forward_eps: null, bvps: null, ebitda_ttm: null, sales_ttm: null, ffo_per_share: null, mid_cycle_ebitda: null } }));
    expect(r.fair_value).toBeNull();
    expect(r.verdict.label).toBe("Insufficient data");
    expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/);
  });
});

describe("minimum peer rule and peer screen", () => {
  test("comps method drops with a reason when fewer than 4 peers survive outlier removal", () => {
    const peers = [{ ticker: "A", market_cap: 1, pe_ttm: 18, ev_ebitda: 12 }, { ticker: "B", market_cap: 1, pe_ttm: 22, ev_ebitda: 14 }, { ticker: "C", market_cap: 1, pe_ttm: 20, ev_ebitda: 13 }];
    expect(peerStats(peers, "pe_ttm").median).toBeNull();
    const r = buildValuation(baseInput({ peers }));
    const comps = r.methods.find(m => m.id === "relative_peers")!;
    expect(comps.status).not.toBe("used");
    expect(comps.weight).toBe(0);
    expect(String(comps.reason)).toContain("after outlier removal");
  });
  test("4 peers, one an outlier, leaves 3 and drops; 5 with one outlier keeps 4", () => {
    const mk = (ms: number[]) => ms.map((pe_ttm, i) => ({ ticker: `P${i}`, market_cap: 1, pe_ttm }));
    expect(peerStats(mk([10, 11, 12, 200]), "pe_ttm").median).toBeNull();
    expect(peerStats(mk([10, 11, 12, 13, 200]), "pe_ttm").median).toBe(11.5);
  });
  const c = (ticker: string, cap: number, gm: number | null, source: PeerCandidate["source"] = "company"): PeerCandidate => ({ ticker, market_cap: cap, gross_margin: gm, source });
  test("mega caps use 0.1×–10× and a 15pp gross-margin screen; company peers come first", () => {
    const s = selectPeers({ ticker: "BIG", market_cap: 4e12, gross_margin: 0.46 },
      [c("MSFT", 3.5e12, 0.69), c("GOOGL", 3e12, 0.59), c("DELL", 0.09e12, 0.22), c("SONY", 0.15e12, 0.28), c("AMZN", 2.4e12, 0.49, "industry")]);
    expect(s.mega_cap).toBe(true);
    expect(s.peers.map(p => p.ticker)).toEqual(["GOOGL", "AMZN"]);
    expect(s.decisions.find(d => d.ticker === "DELL")?.reason).toContain("outside 0.1×–10×");
    expect(s.decisions.find(d => d.ticker === "MSFT")?.reason).toContain("15pp");
  });
  test("sector expansion requires both SIC alignment and mega-cap margin similarity", () => {
    const target = { ticker:"BIG", market_cap:4e12, gross_margin:0.46, sic:3571 };
    const sector = (id:string, margin:number|null, sic:number) => ({...c(id,2e12,margin,"sector"),sic});
    const panel = [sector("FIT",0.50,3572),sector("DIFFERENT",0.72,3572),
      sector("UNKNOWN",null,3572),sector("OTHER",0.46,7372)];
    const result = selectPeers(target,panel);
    expect(result.peers.map(p=>p.ticker)).toEqual(["FIT"]);
    expect(result.decisions[1].reason).toContain("15pp");
    expect(result.decisions[2].reason).toContain("margin unavailable");
    expect(result.decisions[3].reason).toContain("outside target major group");
    expect(selectPeers({...target,sic:null},panel).peers).toHaveLength(0);
  });
  test("skip broader metrics only when all ten company slots pass independently", () => {
    const target = { ticker:"BIG", market_cap:4e12, gross_margin:0.46, sic:3571 };
    const panel = Array.from({length:10},(_,i)=>c("C"+i,2e12,0.46));
    expect(companyPanelFull(target,panel)).toBe(true);
    expect(selectPeers(target,[...panel,c("EXTRA",2e12,0.46,"industry")]).peers).toEqual(panel);
    expect(companyPanelFull(target,panel.slice(1))).toBe(false);
    expect(companyPanelFull(target,[...panel.slice(1),panel[1]])).toBe(false);
    expect(companyPanelFull({...target,sic:6021},panel)).toBe(false);
    expect(companyPanelFull(target,[...panel.slice(1),c("BAD",2e12,0.88)])).toBe(false);
  });
  test("non-mega caps use 0.2×–5× and no margin screen", () => {
    const s = selectPeers({ ticker: "MID", market_cap: 10e9, gross_margin: 0.4 }, [c("A", 3e9, 0.9), c("B", 0.5e9, 0.4)]);
    expect(s.peers.map(p => p.ticker)).toEqual(["A"]);
  });
  test("override peers skip the screens", () => {
    const s = selectPeers({ ticker: "BIG", market_cap: 4e12, gross_margin: 0.46 }, [c("DELL", 0.09e12, 0.22, "override")], true);
    expect(s.peers.map(p => p.ticker)).toEqual(["DELL"]);
  });
});
describe("peer screen fallbacks", () => {
  const c = (ticker: string, cap: number, gm: number | null): PeerCandidate => ({ ticker, market_cap: cap, gross_margin: gm, source: "company" });
  test("mega caps without a reported gross margin (banks) skip the margin screen", () => {
    const s = selectPeers({ ticker: "BANK", market_cap: 800e9, gross_margin: null }, [c("A", 300e9, null), c("B", 100e9, null)]);
    expect(s.peers.length).toBe(2);
  });
  test("non-mega caps widen to 0.1×–10× only when fewer than 4 fit 0.2×–5×, with a note", () => {
    const s = selectPeers({ ticker: "MID", market_cap: 50e9, gross_margin: 0.9 }, [c("A", 60e9, 0.8), c("B", 15e9, 0.7), c("C", 8e9, 0.7), c("D", 6e9, 0.7), c("E", 1e9, 0.7)]);
    expect(s.peers.map(p => p.ticker)).toEqual(["A", "B", "C", "D"]);
    expect(s.decisions.find(d => d.ticker === "E")?.included).toBe(false);
    expect(s.notes.join(" ")).toContain("were added");
  });
});
describe("financial and curated peers", () => {
  const b = (ticker: string, sic: number | null, cap = 300e9): PeerCandidate => ({ ticker, market_cap: cap, gross_margin: null, source: "company", sic });
  test("size fallback cannot bring back excluded industries", () => {
    const s = selectPeers({ ticker: "BANK", market_cap: 30e9, gross_margin: null, sic: 6021 },
      [b("A", 6021, 30e9), b("V", 7389, 30e9), b("INS", 6331, 30e9)]);
    expect(s.peers.map(p => p.ticker)).toEqual(["A"]);
    expect(selectPeers({ ticker: "INS", market_cap: 30e9, gross_margin: null, sic: 6331 },
      [b("A", 6021, 30e9)]).peers).toHaveLength(0);
  });
  test("bank peers must share the SIC group; V, MA and BRK never qualify", () => {
    const s = selectPeers({ ticker: "JPM", market_cap: 850e9, gross_margin: null, sic: 6021 },
      [b("BAC", 6021), b("WFC", 6021), b("C", 6021), b("USB", 6021), b("PNC", 6021), b("V", 7389), b("MA", 7389), b("BRK.A", 6331), b("GS", 6211)]);
    expect(s.peers.map(p => p.ticker)).toEqual(["BAC", "WFC", "C", "USB", "PNC"]);
    expect(s.decisions.find(d => d.ticker === "GS")?.reason).toContain("industry group 602x");
  });
  test("fewer than 4 in the group widens to SIC 6000–6099 banks only", () => {
    const s = selectPeers({ ticker: "JPM", market_cap: 850e9, gross_margin: null, sic: 6021 },
      [b("BAC", 6021), b("WFC", 6021), b("COF", 6035), b("SCHW", 6211), b("MS", 6211), b("V", 7389), b("XYZ", 6099)]);
    expect(s.peers.map(p => p.ticker)).toEqual(["BAC", "WFC", "COF", "XYZ"]);
    expect(s.decisions.find(d => d.ticker === "MS")?.reason).toContain("outside banks");
  });
  test("curated sets skip size and margin screens and are labelled", () => {
    const s = selectPeers({ ticker: "AAPL", market_cap: 5e12, gross_margin: 0.47 }, [{ ...b("INTC", null, 0.1e12), gross_margin: 0.3, source: "curated" }], "curated", "Mega-cap platform tech");
    expect(s.peers.map(p => p.ticker)).toEqual(["INTC"]);
    expect(s.notes[0]).toContain("Curated peer set");
    expect(s.notes[0]).toContain("Mega-cap platform tech");
  });
});

describe("own-history comparability and two-stage start growth", () => {
  const hist = { ev_ebitda: [2025, 2024, 2023, 2022, 2021].map((y, i) => ({ period: `${y}-12-31`, v: [30, 45, 55, 50, 40][i] })),
    pe: [2025, 2024, 2023, 2022, 2021].map((y, i) => ({ period: `${y}-12-31`, v: [35, 60, 70, 65, 50][i] })) };
  // Revenue 3x in 4 years (~32% CAGR), positive margins → high growth.
  const fastYears = years([3000, 2000, 1500, 1200, 1000], [0.5, 0.45, 0.3, 0.25, 0.2], [900, 600, 300, 200, 150]);
  test("fast growers don't use own-history multiples set on much smaller earnings", () => {
    const r = buildValuation(baseInput({ years: fastYears, own_history: hist }));
    expect(r.classification.type).toBe("high_growth");
    const own = r.methods.find(m => m.id === "own_history")!;
    expect(own.status).not.toBe("used");
    expect(String(own.reason)).toMatch(/aren't comparable/);
    expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/);
  });
  test("steady companies still compute own-history multiples, as a zero-weight cross-check", () => {
    const r = buildValuation(baseInput({ own_history: hist }));
    const own = r.methods.find(m => m.id === "own_history")!;
    expect(own.status).toBe("cross_check"); expect(own.weight).toBe(0); expect(own.value_per_share).not.toBeNull();
  });
  test("two-stage DCF never starts from a boom-era CAGR above the cap", () => {
    const seen: (number | null | undefined)[] = [];
    const spy: DcfRunner = (p) => { seen.push(p.base_growth_override); return fakeDcf(p); };
    buildValuation(baseInput({ years: years([3000, 1800, 1100, 700, 400], [0.55, 0.5, 0.35, 0.3, 0.25], [1200, 700, 300, 150, 60]), dcf: spy }));
    expect(seen.length).toBeGreaterThan(0);
    for (const g of seen) expect(g ?? 0).toBeLessThanOrEqual(0.3 + 1e-12);
  });
});

describe("cash-conversion peer multiple", () => {
  test("P/FCF requires matching trailing periods and skips annual-only FCF", () => {
    const peers = [20, 25, 30, 35].map((p_fcf, i) => ({ ticker: `F${i}`, market_cap: 1, pe_ttm: 20, ev_ebitda: 13, ev_sales: 3, p_fcf }));
    const r = buildValuation(baseInput({ peers }));
    const rel = r.methods.find(m => m.id === "relative_peers")!;
    const sub = (rel.inputs.sub_methods as Record<string, { applied_multiple?: number } | null>).p_fcf;
    expect(sub).not.toBeNull();
    expect(JSON.stringify(rel.inputs.components)).not.toContain("P/FCF");
    const matched = buildValuation(baseInput({ peers, target: { ...baseInput().target, fcf_per_share_ttm: 4 } }));
    expect(matched.methods.find(m => m.id === "relative_peers")!.inputs.components)
      .toContainEqual({ label: "P/FCF (trailing)", weight: 0.15, value: 110 });
    expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity/);
  });
  test("peers with negative or extreme P/FCF are excluded before the median", () => {
    const peers = [-40, 25, 30, 35, 40, 500].map((p_fcf, i) => ({ ticker: `G${i}`, market_cap: 1, pe_ttm: 20, ev_ebitda: 13, p_fcf }));
    const r = buildValuation(baseInput({ peers }));
    const info = (r.methods.find(m => m.id === "relative_peers")!.inputs.sub_methods as Record<string, { median?: number } | null>).p_fcf;
    expect(info?.median).toBe(32.5);
  });
});

describe("v4: peer comparables + forward exit multiple", () => {
  const fwdPeers = [{ ticker: "A", market_cap: 1, pe_ttm: 18, forward_pe: 16, ev_ebitda: 12, pb: 3 }, { ticker: "B", market_cap: 1, pe_ttm: 22, forward_pe: 20, ev_ebitda: 14, pb: 4 },
    { ticker: "C", market_cap: 1, pe_ttm: 20, forward_pe: 18, ev_ebitda: 13, pb: 5 }, { ticker: "D", market_cap: 1, pe_ttm: 20, forward_pe: 18, ev_ebitda: 13, pb: 4 }];
  const fwd = (over: Partial<ValuationInput> = {}) => baseInput({ peers: fwdPeers, risk_free_rate: 0.04, equity_risk_premium: { rate: 0.05, as_of: null, source: "test", fallback: false }, ...over });
  test("forward exit = NTM EPS × (1 + faded implied growth) × peers' forward P/E ÷ (1 + cost of equity)", () => {
    const r = buildValuation(fwd());
    const m = r.methods.find(x => x.id === "forward_exit")!;
    expect(m.status).toBe("used");
    // implied growth 6/5 − 1 = 20%, faded × 0.6 = 12%; peers' forward P/E median 18; ke = 4% + 1.1 × 5% = 9.5%.
    expect(m.value_per_share!).toBeCloseTo(Math.sqrt(100 * 108) * 1.12 / 1.095, 6);
    expect(r.peer_target_12m).toBeCloseTo(Math.sqrt(100 * 108) * 1.12, 6);
    expect(m.inputs.year2_growth).toBeCloseTo(0.12, 12);
    expect(m.scenarios.bear!).toBeLessThan(m.scenarios.base!); expect(m.scenarios.base!).toBeLessThan(m.scenarios.bull!);
  });
  test("weights: peers 70%, forward exit 15%, exit-multiple DCF 15%; Gordon and own history are cross-checks", () => {
    const r = buildValuation(fwd());
    const w = Object.fromEntries(r.methods.map(m => [m.id, m.weight]));
    expect(w.relative_peers).toBeCloseTo(0.70, 9); expect(w.forward_exit).toBeCloseTo(0.15, 9); expect(w.dcf_exit).toBeCloseTo(0.15, 9);
    expect(w.dcf_gordon).toBe(0); expect(r.methods.find(m => m.id === "dcf_gordon")!.status).toBe("cross_check");
  });
  test("stable earnings and enterprise multiples redistribute missing cash flow weight", () => {
    const r = buildValuation(fwd());
    const peers = r.methods.find(m => m.id === "relative_peers")!;
    // forward P/E part: geometric mean of spot 100 and 6 × 18 = 108 (growth regression falls back to the median with < 6 peers).
    // trailing parts: EV/EBITDA (13 × 80 − 50) / 10 = 99; EV/Sales and P/FCF have no peer data → dropped.
    expect(peers.value_per_share!).toBeCloseTo((60 * Math.sqrt(100 * 108) + 25 * 99) / 85, 6);
  });
  test("growth beyond the clamp and missing cost of equity are handled", () => {
    const hot = buildValuation(fwd({ target: { ...baseInput().target, eps_ttm: 4, forward_eps: 9 } }));   // implied +125% → capped 60%, faded 36% → capped 25%
    expect(hot.methods.find(m => m.id === "forward_exit")!.inputs.year2_growth).toBeCloseTo(0.25, 12);
    const noRf = buildValuation(fwd({ risk_free_rate: null }));
    expect(noRf.peer_target_12m).toBeNull();
    expect(noRf.methods.find(m => m.id === "forward_exit")!.reason).toMatch(/Cost of equity unavailable/);
    expect(JSON.stringify(hot)).not.toMatch(/NaN|Infinity/);
  });
  test("high net claims favor EV and missing cash flow redistributes weight", () => {
    const r = buildValuation(fwd({ net_claims: 260 }));
    const inputs = r.methods.find(m => m.id === "relative_peers")!.inputs;
    expect(inputs.profile).toBe("leveraged");
    const parts = inputs.components as {weight: number}[];
    expect(parts).toHaveLength(2);
    expect(parts[1].weight).toBeCloseTo(65 / 85, 9);
  });
  test("premiums and discounts converge symmetrically without using analyst targets", () => {
    for (const price of [80, 150]) {
      const r = buildValuation(fwd({price}));
      const x = r.methods.find(m=>m.id==="forward_exit")!;
      expect(x.inputs.exit_multiple).toBeCloseTo(Math.sqrt(price/6 * 18),8);
      const other = buildValuation(fwd({price, analyst:{recommendation:null,source:"test",targets:{mean:500,low:null,high:null,count:10}}}));
      expect(other.methods.find(m=>m.id==="forward_exit")!.inputs.exit_multiple).toBe(x.inputs.exit_multiple);
      expect(other.peer_target_12m).toBeNull();
      expect(other.peer_target_reason).toMatch(/consensus/);
    }
  });
  test("price gap still blocks large forecast moves", () => {
    const r = buildValuation(fwd({price:55}));
    expect(r.peer_target_12m).toBeNull();
    expect(r.peer_target_reason).toMatch(/current price/);
  });
  test("out-of-band forward multiple is excluded from both paths", () => {
    const r = buildValuation(fwd({ price: 30 }));
    expect(r.methods.find(m => m.id === "relative_peers")!.inputs.pe_basis).toContain("outside peer");
    expect(r.methods.find(m => m.id === "forward_exit")!.weight).toBe(0);
  });
  test("oil producers and refiners use cycle profits even with smooth history", () => {
    for (const sic of [1311, 2911]) {
      const r = buildValuation(fwd({ sic, previous_classification: "mature" }));
      expect(r.classification.type).toBe("cyclical");
      expect(r.methods.find(m => m.id === "forward_exit")!.weight).toBe(0);
    }
  });
  test("forward EPS far above trailing blocks the exit multiple", () => {
    const r = buildValuation(fwd({ target: { ...baseInput().target, eps_ttm: 1, forward_eps: 6 } }));
    expect(r.methods.find(m => m.id === "forward_exit")!.reason).toMatch(/limit/);
  });
  test("year-2 growth prefers trailing revenue growth over adjusted-vs-GAAP implied EPS growth", () => {
    const r = buildValuation(fwd({ target: { ...baseInput().target, eps_ttm: 2, forward_eps: 5.5, revenue_growth: 0.1 } }));   // GAAP charge: implied +175%
    const m = r.methods.find(x => x.id === "forward_exit")!;
    expect(m.inputs.year2_growth).toBeCloseTo(0.06, 12);
    expect(String(m.inputs.year2_growth_source)).toMatch(/revenue growth/);
  });
  test("forward P/E far below peers (peak-cycle earnings) flags the forward exit instead of pricing peak EPS at a peer multiple", () => {
    const r = buildValuation(fwd({ price: 30 }));   // own forward P/E 5 vs peer median 18 → 0.28× of peers
    expect(r.methods.find(m => m.id === "forward_exit")!.reason).toMatch(/peak-cycle/);
  });
  test("cyclicals hold forward earnings flat in year 2", () => {
    const cyc = years([1000, 1200, 900, 1100, 800], [0.1, 0.25, 0.02, 0.2, 0.05], [50, 200, -10, 150, 20]);
    const r = buildValuation(fwd({ sic: 1311, years: cyc, target: { ...baseInput().target, revenue_growth: 0.4 } }));
    expect(r.classification.type).toBe("cyclical");
    const m = r.methods.find(x => x.id === "forward_exit")!;
    expect(m.inputs.year2_growth).toBe(0);
  });
  test("profitable companies are never priced on revenue (EV/Sales stays out of the peer blend)", () => {
    const peersWithSales = fwdPeers.map(p => ({ ...p, ev_sales: 2 }));
    const r = buildValuation(fwd({ peers: peersWithSales }));
    const peers = r.methods.find(m => m.id === "relative_peers")!;
    expect(JSON.stringify(peers.inputs)).not.toMatch(/EV\/Sales \(trailing\)/);
    expect(peers.value_per_share!).toBeCloseTo((60 * Math.sqrt(100 * 108) + 25 * 99) / 85, 6);   // forward P/E + EV/EBITDA only
  });
});

import { calendarize, profileFor, project, type Forecast } from "./projected.ts";
describe("calendarized forward comparables", () => {
  const row=(ticker:string):Forecast=>({ticker,price:100,marketCap:1000,ev:1050,fcf:50,
    fy0:"2027-12-03",fy1:"2028-12-03",sales0:500,sales1:500,revenue:500,ebitda:100,eps0:5,eps1:5});
  const panel=["TEST","A","B","C","D"].map(row);
  test("FY2 holds FY1 EPS per revenue dollar through both margin contractions and expansions",()=>{
    for (const eps0 of [4, 8]) {
      const f = {...row("X"), eps0, eps1:6, sales0:500, sales1:720};
      const r = calendarize(f, f.fy0)!;
      expect(r.eps!.now).toBe(6);
      expect(r.eps!.exit).toBeCloseTo(7.2);
      expect(r.epsBasis).toBe("constant_fy1_margin");
      expect(calendarize(f,f.fy0,false)!.eps!.exit).toBeCloseTo(6*Math.sqrt(6/eps0));
      expect(calendarize({...f,sales1:null},f.fy0)!.epsBasis).toBe("faded_eps_growth");
    }
  });
  test("projected fences treat reciprocal relative distances equally",()=>{
    const screen=(xs:number[])=>peerStats(xs.map((forward_pe,i)=>({ticker:String(i),market_cap:1,forward_pe})),"forward_pe",true);
    const xs=[12.2,19.3,21.8,25.4,35.2];
    const a=screen(xs), b=screen(xs.map(x=>400/x));
    expect(a.values.map(x=>x.included)).toEqual(b.values.map(x=>x.included));
    expect(a.used).toHaveLength(4);
    expect(a.median).toBeCloseTo(23.6);
  });
  test("extreme relative multiples have a bounded and symmetric effect",()=>{
    const run=(ratio:number)=>project({...baseInput(),price:100,as_of:panel[0].fy0,
      forecasts:panel.map((f,i)=>({...f,price:i?100*ratio:100}))},"high_growth",peerStats)!
      .parts.find(p=>p.label==="Forward P/E")!.applied;
    expect(run(1)).toBeCloseTo(20);
    expect(run(4)*run(0.25)).toBeCloseTo(400);
    expect(run(4)).toBeLessThan(20*Math.sqrt(2));
    expect(run(4)).toBeGreaterThan(run(2));
  });
  test("software uses enterprise peers only when cash multiples cannot be formed",()=>{
    const run=(forecasts:Forecast[])=>project({...baseInput(),sic:7372,forecasts,as_of:panel[0].fy0},
      "stable_compounder",peerStats)!.parts.map(x=>x.label);
    expect(run(panel)).toEqual(["Forward P/E","Forward P/FCF"]);
    expect(run([{...panel[0],fcf:null},...panel.slice(1)])).toEqual(["Forward P/E","Forward EV/EBITDA"]);
    expect(run(panel.map(f=>({...f,fcf:null,ev:null})))).toEqual(["Forward P/E"]);
  });
  test("blending changes only the displayed forward estimate and leaves the raw model intact",()=>{
    const input=baseInput({forecasts:panel});
    const raw=buildValuation(input);
    const mixed=buildValuation({...input,analyst:{...input.analyst,retrieved_at:input.as_of,
      targets:{mean:120,low:100,high:140,count:12}}});
    expect(mixed.peer_target_12m).toEqual(raw.peer_target_12m);
    expect(mixed.fair_value).toEqual(raw.fair_value);
    expect(mixed.verdict).toEqual(raw.verdict);
    expect(raw.balanced_12m!.analyst_weight).toBe(0);
    expect(mixed.balanced_12m!.target).toBeCloseTo(108);
    expect(buildValuation({...input,analyst:{...mixed.analyst,retrieved_at:input.as_of,
      targets:{mean:300,low:250,high:350,count:12}}}).balanced_12m).toBeNull();
  });
  test("enterprise bridge, normalized peer components and appropriate history weighting",()=>{
    const v=buildValuation(baseInput({forecasts:panel}));
    expect(v.target_basis).toBe("Forward EV/EBITDA + Forward P/E");
    expect(v.weights.defaults).toMatchObject({relative_peers:0.7,dcf_exit:0.2,own_history:0.1});
    expect(v.peer_target_12m).toBeCloseTo(100,5);
    const component=v.methods.find(m=>m.id==="relative_peers")!.inputs.components as {weight:number;median:number}[];
    expect(component[0].weight).toBeCloseTo(4/7,8);
    expect(component[0].median).toBe(10.5);
  });
  test("missing forecasts and impossible multiples cannot inflate peer stability",()=>{
    const peers=[...baseInput().peers, ...["EMPTY","IMPOSSIBLE"].map(ticker=>({ticker,market_cap:1000}))];
    const forecasts=[...panel,{...row("IMPOSSIBLE"),price:1e6,ev:1e10}];
    const r=buildValuation(baseInput({peers,forecasts}));
    expect(r.peer_omissions.map(x=>x.ticker)).toEqual(["A","B","C","D"]);
    expect(r.target_stability).toEqual({trials:4,failed:4,max_change:null});
    expect(r.peer_target_12m).toBeCloseTo(100,5);
  });
  test("a conflict between adjusted EPS and projected EBITDA reduces only the enterprise weight",()=>{
    const v=buildValuation(baseInput({forecasts:[{...panel[0],eps1:11},...panel.slice(1)]}));
    expect(v.earnings_basis_conflict).toBe(true);
    const parts=v.methods.find(m=>m.id==="relative_peers")!.inputs.components as {weight:number}[];
    expect(parts[0].weight).toBeCloseTo(0.4,8);
    expect(parts[1].weight).toBeCloseTo(0.6,8);
  });
  test("uses only eligible peers per metric and records a missing forecast",()=>{
    const extra={...row("Z"),eps1:null};
    const v=buildValuation(baseInput({peers:[...baseInput().peers,{ticker:"Z",market_cap:1}],forecasts:[...panel,extra]}));
    expect(v.target_peers[0].tickers).toEqual(["A","B","C","D","Z"]);
    expect(v.target_peers[1].tickers).toEqual(["A","B","C","D"]);
    expect(v.earnings_basis_conflict).toBe(false);
  });
  test("forecast mismatch reduces reliance on otherwise identical peer multiples",()=>{
    const reliance=(forecasts:Forecast[])=>{
      const r=buildValuation(baseInput({forecasts})).methods.find(m=>m.id==="relative_peers")!;
      return (r.inputs.peer_audit as {forward_pe:{peerWeight:number}}).forward_pe.peerWeight;
    };
    expect(reliance(panel)).toBeGreaterThan(reliance([{...panel[0],sales1:750},...panel.slice(1)]));
  });
  test("missing operating data never creates a stronger P/E match",()=>{
    const weight=(forecasts:Forecast[])=>{
      const m=buildValuation(baseInput({forecasts})).methods.find(m=>m.id==="relative_peers")!;
      return (m.inputs.peer_audit as {forward_pe:{peerWeight:number}}).forward_pe.peerWeight;
    };
    const company={...panel[0],ebitda:250,fcf:250};
    const full=panel.slice(1).map(f=>({...f,ebitda:50,fcf:50}));
    const sparse=full.map(f=>({...f,ebitda:null,fcf:null}));
    expect(weight([company,...full])).toBeGreaterThan(1/3);
    expect(weight([company,...sparse])).toBeLessThan(weight([company,...full]));
    expect(weight([company,...sparse])).toBeLessThan(weight([company,...panel.slice(1)]));
  });
  test("historical exit uses the EBITDA that will be trailing at the horizon",()=>{
    const run=(periods:string[],v=12.5)=>buildValuation(baseInput({forecasts:panel,
      own_history:{ev_ebitda:periods.map(period=>({period,v}))}}));
    const dates=["2025-12-31","2024-12-31","2023-12-31"];
    const r=run(dates);
    expect(r.target_history_weight).toBe(0.1);
    expect(r.target_steps!.peers).toBeCloseTo(run(dates,30).peer_target_12m!,6);
    expect(r.target_stability).toEqual({ trials: 4, failed: 4, max_change: null });
    expect(r.target_steps!.unchanged).toBeGreaterThan(0);
    expect(r.peer_target_12m).toBeCloseTo(102,6);
    expect(run(dates,30).target_history_weight).toBe(0);
    expect(run(["2025-12-31","2024-12-31","2022-12-31"]).target_history_weight).toBe(0);
    expect(run(["2021-12-31","2020-12-31","2019-12-31"]).target_history_weight).toBe(0);
    expect(run(["2027-12-31","2026-12-31","2025-12-31"]).target_history_weight).toBe(0);
  });
  test("never double-count a ticker or fill a peer gap with the issuer",()=>{
    expect(buildValuation(baseInput({forecasts:[...panel.slice(0,4),panel[1],panel[0]]})).target_basis).toBeNull();
  });
  test("missing net claims drops enterprise leg and preserves P/E",()=>{
    expect(buildValuation(baseInput({forecasts:panel,net_claims:null})).target_basis).toBe("Forward P/E");
  });
  test("fiscal interpolation and stale dates",()=>{
    const f={...row("X"),sales1:720};
    expect(calendarize(f,"2027-12-03")?.ebitdaForecast?.now).toBeCloseTo(144);
    expect(calendarize(f,"2027-12-03")?.ebitdaForecast?.exit).toBeCloseTo(172.8);
    expect(calendarize(f,"2028-01-01")).toBeNull();
    expect(calendarize({...f,fy1:f.fy0},"2027-12-03")).toBeNull();
  });
  test("forward multiples reject stale and future prices during the fiscal year",()=>{
    const asOf="2027-05-12T15:00:00Z";
    const quoteSeconds=Date.parse(asOf)/1000;
    const priced=(age:number)=>calendarize({...row("TEST"),quoteSeconds:quoteSeconds-age},asOf);
    expect(priced(7*86400)).not.toBeNull();
    expect(priced(7*86400+1)).toBeNull();
    expect(priced(-1)).toBeNull();
    expect(priced(NaN)).toBeNull();
  });
  test("fiscal close uses UTC dates and a bounded, quote-checked rollover",()=>{
    const asOf="2027-12-04T15:00:00Z";
    const f={...row("X"),sales1:720,quoteSeconds:Date.parse(asOf)/1000};
    const close=calendarize({...f,quoteSeconds:Date.parse("2027-12-03T21:00:00Z")/1000},"2027-12-03T23:59:59Z")!;
    expect(close.rollover).toBe(false);
    expect(close.sales!.now).toBe(720);
    const next=calendarize(f,asOf)!;
    expect(next.rollover).toBe(true);
    expect(next.sales!.now).toBeCloseTo(720+144/365.25,6);
    expect(next.sales!.exit).toBeCloseTo(close.sales!.exit,6);
    expect(calendarize({...f,quoteSeconds:f.quoteSeconds+1},asOf)).toBeNull();
    expect(calendarize(f,"2027-12-12")).toBeNull();
    expect(calendarize({...f,quoteSeconds:Date.parse("2028-01-18")/1000},"2028-01-18")).toBeNull();
    expect(calendarize({...f,sales1:null},asOf)?.sales).toBeNull();
  });
  test("large moves require coverage, agreement and a defensible benchmark",()=>{
    const fast=[{...row("TEST"),sales1:800,eps1:8},...panel.slice(1)];
    const run=(count:number,mean:number,forecasts=fast)=>buildValuation(baseInput({forecasts,
      analyst:{recommendation:null,source:"test",targets:{mean,low:mean-5,high:mean+5,count}}}));
    expect(run(8,160).large_move).toBe(true);
    expect(run(2,160).peer_target_12m).toBeNull();
    expect(run(8,90).peer_target_12m).toBeNull();
    expect(run(8,160,[{...fast[0],sales1:900,eps1:5},...fast.slice(1)]).peer_target_12m).toBeNull();
  });
  test("industry and special method routing",()=>{
    expect(profileFor("mature",7372)).toBe("software");
    expect(profileFor("mature",2086)).toBe("staples");
    expect(profileFor("mature",3510)).toBe("industrial");
    expect(profileFor("high_growth",3674)).toBe("growth");
    expect(profileFor("financial",6021)).toBe("financial");
    expect(profileFor("unprofitable_growth",7372)).toBe("loss");
    expect(profileFor("cyclical",1311)).toBeNull();
    expect(profileFor("reit",6798)).toBeNull();
  });
});
