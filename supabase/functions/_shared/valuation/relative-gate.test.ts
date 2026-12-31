import { describe, expect, test } from "bun:test";
import { adjustMultiple, fitGrowthMargin, minR2ForPeers, regressionGate } from "./relative.ts";
import { RELATIVE } from "./config.ts";

// A 6-peer set whose fit clears the old fixed 0.30 bar but is not distinguishable from
// noise at 6 peers (R² = 0.45, needs 0.86). Found by search, not by hand: hand-chosen
// numbers tend to sit almost exactly on a plane, which is itself the point below.
const WEAK_6 = [
  { multiple: 20.0, growth: 0.033, margin: 0.160 },
  { multiple: 23.7, growth: 0.129, margin: 0.193 },
  { multiple: 16.0, growth: 0.009, margin: 0.158 },
  { multiple: 19.3, growth: 0.128, margin: 0.170 },
  { multiple: 23.5, growth: 0.073, margin: 0.097 },
  { multiple: 17.2, growth: -0.083, margin: 0.285 },
];
// Same size, genuinely priced on growth and margin (R² = 0.99).
const STRONG_6 = [
  { multiple: 21.6, growth: 0.048, margin: 0.195 },
  { multiple: 28.8, growth: 0.092, margin: 0.275 },
  { multiple: 21.0, growth: 0.070, margin: 0.159 },
  { multiple: 29.5, growth: 0.114, margin: 0.236 },
  { multiple: 21.9, growth: 0.059, margin: 0.197 },
  { multiple: 23.4, growth: 0.054, margin: 0.229 },
];
const statsOf = (peers: { multiple: number }[]) => {
  const v = peers.map((p) => p.multiple).sort((a, b) => a - b);
  const at = (q: number) => v[Math.min(v.length - 1, Math.floor(q * (v.length - 1)))];
  return { median: at(0.5), p25: at(0.25), p75: at(0.75) };
};
const target = { growth: 0.09, margin: 0.21 };

describe("minR2ForPeers", () => {
  test("matches the closed-form Beta tail for k = 2", () => {
    // P(R² >= r) = (1 - r)^((n-3)/2) under the null, inverted at alpha.
    for (const n of [6, 8, 10, 15, 20, 30, 50]) {
      const r = minR2ForPeers(n, 0.05);
      expect(Math.pow(1 - r, (n - 3) / 2)).toBeCloseTo(0.05, 10);
    }
  });

  test("a fit on noise averages R² = 2/(n-1), which exceeds 0.3 at the 6-peer floor", () => {
    // Not an assertion about our code -- it is why a fixed threshold cannot work.
    // At n = 6 the expected R² of a fit on nothing is 0.40, already past a 0.3 bar.
    expect(2 / (6 - 1)).toBeGreaterThan(RELATIVE.min_r2);
    // ...and the honest 5% threshold there is far higher than 0.3.
    expect(minR2ForPeers(6)).toBeCloseTo(0.8643, 4);
  });

  test("the published calibration table", () => {
    expect(minR2ForPeers(6)).toBeCloseTo(0.8643, 4);
    expect(minR2ForPeers(8)).toBeCloseTo(0.6983, 4);
    expect(minR2ForPeers(10)).toBeCloseTo(0.5751, 4);
    expect(minR2ForPeers(15)).toBeCloseTo(0.3930, 4);
    expect(minR2ForPeers(20)).toBeCloseTo(0.2970, 4);
    expect(minR2ForPeers(30)).toBeCloseTo(0.1990, 4);
  });

  test("relaxes monotonically as peers are added", () => {
    for (let n = 5; n < 60; n++) expect(minR2ForPeers(n + 1)).toBeLessThan(minR2ForPeers(n));
  });

  test("nothing is testable without residual degrees of freedom", () => {
    // 3 parameters and 3 points fit exactly; R² = 1 means nothing there.
    for (const n of [0, 1, 2, 3]) expect(minR2ForPeers(n)).toBe(1);
    expect(minR2ForPeers(NaN)).toBe(1);
    expect(minR2ForPeers(Infinity)).toBe(1);
  });

  test("a stricter alpha demands a higher R²", () => {
    expect(minR2ForPeers(10, 0.01)).toBeGreaterThan(minR2ForPeers(10, 0.05));
    expect(minR2ForPeers(10, 0.10)).toBeLessThan(minR2ForPeers(10, 0.05));
  });
});

describe("regressionGate", () => {
  test("significance binds at small peer counts", () => {
    expect(regressionGate(6)).toBeCloseTo(0.8643, 4);
    expect(regressionGate(10)).toBeCloseTo(0.5751, 4);
  });

  test("the explanatory floor takes over once there are enough peers", () => {
    // Significance alone would accept R² = 0.12 at 50 peers, which prices a company
    // off a relationship explaining an eighth of the spread. The floor stops that.
    expect(minR2ForPeers(50)).toBeLessThan(RELATIVE.min_r2);
    expect(regressionGate(50)).toBe(RELATIVE.min_r2);
    expect(regressionGate(30)).toBe(RELATIVE.min_r2);
  });

  test("the crossover is around 20 peers, so behaviour there is unchanged", () => {
    // 0.30 was always the defensible bar at n ~ 20; this change does not move it.
    expect(regressionGate(19)).toBeGreaterThan(RELATIVE.min_r2);
    expect(regressionGate(20)).toBe(RELATIVE.min_r2);
  });

  test("is never below the floor and never above 1", () => {
    for (let n = 0; n < 200; n++) {
      expect(regressionGate(n)).toBeGreaterThanOrEqual(RELATIVE.min_r2);
      expect(regressionGate(n)).toBeLessThanOrEqual(1);
    }
  });
});

describe("adjustMultiple honours the peer-count-aware gate", () => {
  test("a 6-peer fit that clears 0.30 but not 0.86 falls back to the median", () => {
    const fit = fitGrowthMargin(WEAK_6.map((p) => ({ y: p.multiple, growth: p.growth, margin: p.margin })))!;
    expect(fit.r2).toBeGreaterThan(RELATIVE.min_r2);        // would have passed before
    expect(fit.r2).toBeLessThan(regressionGate(6));          // does not now

    const out = adjustMultiple(WEAK_6, target, statsOf(WEAK_6))!;
    expect(out.basis).toBe("median");
    expect(out.reason).toContain("needed at 6 peers");
    expect(out.multiple).toBe(statsOf(WEAK_6).median);
  });

  test("a genuinely strong 6-peer fit is still used", () => {
    // The gate must not simply refuse every small peer set.
    const fit = fitGrowthMargin(STRONG_6.map((p) => ({ y: p.multiple, growth: p.growth, margin: p.margin })))!;
    expect(fit.r2).toBeGreaterThan(regressionGate(6));

    const out = adjustMultiple(STRONG_6, target, statsOf(STRONG_6))!;
    expect(out.basis).toBe("regression");
  });

  test("the fallback still reports the fit it rejected", () => {
    // Keeping the fit on the result is what makes the rejection auditable.
    const out = adjustMultiple(WEAK_6, target, statsOf(WEAK_6))!;
    expect(out.fit).not.toBeNull();
    expect(out.fit!.n).toBe(6);
  });
});
