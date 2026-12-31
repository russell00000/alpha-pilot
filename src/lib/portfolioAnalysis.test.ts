import { describe, expect, test } from "bun:test";
import { buildRebalance, computeRisk, MODELS, sectorBreakdown, type Holding } from "./portfolioAnalysis.ts";

const h = (over: Partial<Holding> & { market_value: number }): Holding => ({
  symbol: "X", quantity: 1, ...over,
});

describe("computeRisk", () => {
  test("an empty portfolio is all zeros rather than NaN", () => {
    const r = computeRisk([]);
    expect(r.totalValue).toBe(0);
    expect(r.positionCount).toBe(0);
    expect(r.hhi).toBe(0);
    expect(r.weightedBeta).toBe(0);
    expect(r.sharpe).toBe(0);
    expect(Number.isFinite(r.volatility)).toBe(true);
  });

  test("holdings worth nothing are treated as an empty portfolio, not a divide by zero", () => {
    const r = computeRisk([h({ market_value: 0 }), h({ market_value: 0 })]);
    expect(r.totalValue).toBe(0);
    expect(Number.isNaN(r.hhi)).toBe(false);
  });

  test("a single position is maximally concentrated", () => {
    const r = computeRisk([h({ market_value: 1000 })]);
    expect(r.hhi).toBeCloseTo(1, 9);
    expect(r.topWeight).toBeCloseTo(1, 9);
    expect(r.diversificationScore).toBe(0);
  });

  test("concentration falls as holdings even out", () => {
    const even = computeRisk(Array.from({ length: 10 }, () => h({ market_value: 100 })));
    const lopsided = computeRisk([h({ market_value: 910 }), ...Array.from({ length: 9 }, () => h({ market_value: 10 }))]);
    expect(even.hhi).toBeCloseTo(0.1, 9);
    expect(lopsided.hhi).toBeGreaterThan(even.hhi);
    expect(even.diversificationScore).toBeGreaterThan(lopsided.diversificationScore);
  });

  test("an unrecognised asset class is treated as equity, not as a 1.0-beta average", () => {
    // normalizeAssetClass ends in `return 'equity'`, so anything unmatched is priced as
    // equity rather than reaching the `?? 1.0` fallback -- which is now unreachable. That
    // fallback was the bug the source comment describes: a bond fund scoring as 1.0 beta.
    const known = computeRisk([h({ market_value: 100, asset_class: "equity" })]);
    const unknown = computeRisk([h({ market_value: 100, asset_class: "timberland" })]);
    expect(known.weightedBeta).toBeCloseTo(1.05, 9);
    expect(unknown.weightedBeta).toBeCloseTo(known.weightedBeta, 9);
  });

  test("classes are matched by substring, so wording decides the bucket", () => {
    // The normalizer matches substrings of Plaid's free-form security.type. That is what
    // makes 'fixed income' and 'cryptocurrency' land correctly, but it also means any
    // label containing 'future' or 'option' is a derivative, whatever else it says.
    const beta = (asset_class: string) => computeRisk([h({ market_value: 100, asset_class })]).weightedBeta;
    expect(beta("wheat futures")).toBeCloseTo(1.6, 9);     // 'future' -> derivative
    expect(beta("employee stock options")).toBeCloseTo(1.6, 9); // 'option' wins over 'stock'
    expect(beta("fixed income")).toBeCloseTo(0.15, 9);      // the space-form Plaid sends
    expect(beta("cryptocurrency")).toBeCloseTo(2.4, 9);
    expect(beta("money market")).toBeCloseTo(0, 9);
  });

  test("asset class is matched case-insensitively", () => {
    const lower = computeRisk([h({ market_value: 100, asset_class: "crypto" })]);
    const upper = computeRisk([h({ market_value: 100, asset_class: "CRYPTO" })]);
    expect(upper.weightedBeta).toBeCloseTo(lower.weightedBeta, 9);
  });

  test("the risk grade follows weighted beta", () => {
    const grade = (asset_class: string) => computeRisk([h({ market_value: 100, asset_class })]).riskGrade;
    expect(grade("cash")).toBe("Conservative");          // beta 0.00
    expect(grade("fixed_income")).toBe("Conservative");  // beta 0.15
    expect(grade("mutual_fund")).toBe("Growth");         // beta 0.95
    expect(grade("etf")).toBe("Growth");                 // beta 1.00
    expect(grade("equity")).toBe("Growth");              // beta 1.05
    expect(grade("crypto")).toBe("Speculative");         // beta 2.40
  });

  test("the bands are exclusive at the top, so beta 1.6 is Speculative", () => {
    // derivative sits exactly on the Aggressive/Speculative boundary, and the
    // comparison is `< 1.6`, so it falls through. Pinned because a later
    // tweak to the derivative beta would move it silently.
    expect(computeRisk([h({ market_value: 100, asset_class: "derivative" })]).riskGrade).toBe("Speculative");
  });

  test("Balanced and Aggressive are only reachable by mixing classes", () => {
    // No single asset class has a beta in [0.5, 0.9) or [1.2, 1.6), so a
    // one-class book can never be graded Balanced or Aggressive.
    const balanced = computeRisk([
      h({ market_value: 500, asset_class: "equity" }),   // 1.05
      h({ market_value: 500, asset_class: "cash" }),     // 0.00
    ]);
    expect(balanced.weightedBeta).toBeCloseTo(0.525, 9);
    expect(balanced.riskGrade).toBe("Balanced");

    const aggressive = computeRisk([
      h({ market_value: 800, asset_class: "equity" }),   // 1.05
      h({ market_value: 200, asset_class: "crypto" }),   // 2.40
    ]);
    expect(aggressive.weightedBeta).toBeCloseTo(1.32, 9);
    expect(aggressive.riskGrade).toBe("Aggressive");
  });

  test("sharpe is finite and non-negative for long-only books", () => {
    const r = computeRisk([h({ market_value: 1000, asset_class: "equity" })]);
    expect(Number.isFinite(r.sharpe)).toBe(true);
    expect(r.sharpe).toBeGreaterThan(0);
  });
});

describe("sectorBreakdown", () => {
  test("groups by sector and sorts by value", () => {
    const rows = sectorBreakdown([
      h({ market_value: 100, sector: "Tech" }),
      h({ market_value: 300, sector: "Energy" }),
      h({ market_value: 100, sector: "Tech" }),
    ]);
    expect(rows.map((r) => r.sector)).toEqual(["Energy", "Tech"]);
    expect(rows[0].value).toBe(300);
    expect(rows[1].value).toBe(200);
  });

  test("weights sum to one", () => {
    const rows = sectorBreakdown([
      h({ market_value: 100, sector: "Tech" }),
      h({ market_value: 300, sector: "Energy" }),
    ]);
    expect(rows.reduce((s, r) => s + r.weight, 0)).toBeCloseTo(1, 9);
  });

  test("falls back to asset class, then to Other", () => {
    const rows = sectorBreakdown([
      h({ market_value: 10, asset_class: "crypto" }),
      h({ market_value: 10 }),
    ]);
    expect(rows.map((r) => r.sector).sort()).toEqual(["Other", "crypto"]);
  });

  test("an empty portfolio yields no rows rather than dividing by zero", () => {
    expect(sectorBreakdown([])).toEqual([]);
  });
});

describe("buildRebalance", () => {
  const allEquity = [h({ market_value: 1000, asset_class: "equity" })];

  test("every model's targets sum to one", () => {
    for (const [id, m] of Object.entries(MODELS)) {
      const sum = Object.values(m.targets).reduce((s, w) => s + w, 0);
      expect(`${id}:${sum.toFixed(6)}`).toBe(`${id}:1.000000`);
    }
  });

  test("the trades balance: deltas sum to zero", () => {
    for (const id of Object.keys(MODELS) as (keyof typeof MODELS)[]) {
      const rows = buildRebalance(allEquity, id);
      const net = rows.reduce((s, r) => s + r.deltaValue, 0);
      expect(net).toBeCloseTo(0, 6);
    }
  });

  test("an all-equity book is told to sell equity down to the model", () => {
    const rows = buildRebalance(allEquity, "balanced");
    const eq = rows.find((r) => r.asset_class === "equity")!;
    expect(eq.currentWeight).toBeCloseTo(1, 9);
    expect(eq.targetWeight).toBeCloseTo(0.6, 9);
    expect(eq.deltaValue).toBeCloseTo(-400, 6);
    expect(eq.action).toBe("Sell");
  });

  test("bond and cash spellings are bucketed, not treated as separate classes", () => {
    const rows = buildRebalance([
      h({ market_value: 500, asset_class: "Corporate Bond" }),
      h({ market_value: 300, asset_class: "fixed income" }),
      h({ market_value: 200, asset_class: "CASH" }),
    ], "balanced");
    const fi = rows.find((r) => r.asset_class === "fixed_income")!;
    const cash = rows.find((r) => r.asset_class === "cash")!;
    expect(fi.currentValue).toBe(800);
    expect(cash.currentValue).toBe(200);
  });

  test("a drift under two percent is left alone", () => {
    // balanced wants 60% equity; hold 59% and it should not generate a trade.
    const rows = buildRebalance([
      h({ market_value: 590, asset_class: "equity" }),
      h({ market_value: 360, asset_class: "fixed_income" }),
      h({ market_value: 50, asset_class: "cash" }),
    ], "balanced");
    expect(rows.find((r) => r.asset_class === "equity")!.action).toBe("Hold");
    expect(rows.find((r) => r.asset_class === "cash")!.action).toBe("Hold");
  });

  test("crypto has no target in any model, so it is always fully sold", () => {
    // Worth pinning: none of the four models allocates to crypto, so any
    // crypto position is unwound in full. The books still balance, but this
    // is a strong recommendation that no model states out loud.
    const rows = buildRebalance([
      h({ market_value: 800, asset_class: "equity" }),
      h({ market_value: 200, asset_class: "crypto" }),
    ], "aggressive");
    const c = rows.find((r) => r.asset_class === "crypto")!;
    expect(c.targetWeight).toBe(0);
    expect(c.deltaValue).toBeCloseTo(-200, 6);
    expect(c.action).toBe("Sell");
    expect(rows.reduce((s, r) => s + r.deltaValue, 0)).toBeCloseTo(0, 6);
  });

  test("an empty portfolio produces weights of zero rather than NaN", () => {
    const rows = buildRebalance([], "growth");
    for (const r of rows) {
      expect(Number.isNaN(r.currentWeight)).toBe(false);
      expect(r.currentWeight).toBe(0);
      expect(r.targetValue).toBe(0);
    }
  });
});
