import { expect, test } from "bun:test";
import { classifyCompany, classifyWithHysteresis, countMarginDrawdowns, type YearRow } from "./classify.ts";

/** Chronological revenue/margin lists → YearRow[] newest first. */
const profile = (rev: number[], margin: number[], fcfShare = 0.2): YearRow[] =>
  rev.map((r, i) => ({ fiscal_year: 2016 + i, period_end: `${2016 + i}-12-31`, revenue: r, ebit: r * margin[i], fcf: r * fcfShare })).reverse();

// One soft year, then a structural margin step-up (~15% → 60%+), 68%-type revenue CAGR.
const NVDA_LIKE = profile([5, 6.9, 9.7, 11.7, 10.9, 16.7, 26.9, 27.0, 60.9, 130.5, 200], [0.15, 0.25, 0.32, 0.33, 0.26, 0.27, 0.37, 0.15, 0.54, 0.62, 0.6]);
// Several revenue declines and repeated margin drawdowns.
const MU_LIKE = profile([20, 30, 23, 21, 27, 27.7, 30.8, 15.5, 25, 37], [0.1, 0.4, 0.17, 0.02, 0.25, 0.42, 0.31, -0.1, 0.05, 0.3]);
const STEADY = profile([100, 106, 112, 119, 126, 134, 142, 150, 159, 169], [0.3, 0.31, 0.3, 0.29, 0.3, 0.31, 0.3, 0.3, 0.31, 0.3]);

test("NVDA-like structural step-up is high_growth with a cyclicality-risk flag", () => {
  const c = classifyCompany(3674, NVDA_LIKE);
  expect(c.type).toBe("high_growth");
  expect(c.metrics.cyclicality_risk).toBe(true);
  expect(c.flags.length).toBe(1);
});

test("MU-like repeated downturns are cyclical", () => {
  const c = classifyCompany(3674, MU_LIKE);
  expect(c.type).toBe("cyclical");
  expect(c.metrics.cyclical_revenue_declines).toBeGreaterThanOrEqual(2);
  expect(c.metrics.margin_drawdowns).toBeGreaterThanOrEqual(2);
});

test("steady compounder stays stable_compounder with no flag", () => {
  const c = classifyCompany(2080, STEADY);
  expect(c.type).toBe("stable_compounder");
  expect(c.flags).toEqual([]);
});

test("a single down year does not make a company cyclical", () => {
  const rev = [100, 106, 112, 119, 110, 117, 124, 131, 139, 147], m = rev.map(() => 0.3);
  expect(classifyCompany(2080, profile(rev, m)).type).not.toBe("cyclical");
});

test("drawdowns count separately only after recovery", () => {
  expect(countMarginDrawdowns([0.3, 0.2, 0.18, 0.3, 0.2], 0.08, 0.04)).toBe(2);
  expect(countMarginDrawdowns([0.3, 0.2, 0.25, 0.19], 0.08, 0.04)).toBe(1); // never recovered → one drawdown
  expect(countMarginDrawdowns([0.15, 0.3, 0.45, 0.6], 0.08, 0.04)).toBe(0); // one-way move to new highs
});

test("hysteresis switches when the new rule held in two consecutive annual results", () => {
  const c = classifyWithHysteresis(3674, NVDA_LIKE, "cyclical");
  expect(c.type).toBe("high_growth");
  expect(c.hysteresis?.held).toBe(false);
});

test("hysteresis holds the previous type when the new rule held only in the latest year", () => {
  // Steady history, then one boom year: raw = high_growth, prior year = stable_compounder.
  const rev = [100, 106, 112, 119, 126, 134, 142, 150, 159, 230], m = rev.map(() => 0.3);
  const years = profile(rev, m);
  expect(classifyCompany(2080, years).type).toBe("high_growth");
  const c = classifyWithHysteresis(2080, years, "stable_compounder");
  expect(c.type).toBe("stable_compounder");
  expect(c.hysteresis?.held).toBe(true);
});
