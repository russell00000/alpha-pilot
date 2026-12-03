import { describe, expect, test } from "bun:test";
import { DcfInputError, fcff, nopat, syntheticRating, valueFromFcfs, valueSensitivity, type ValueFromFcfsInput } from "./math.ts";

const round1 = (value: number) => Math.round(value * 10) / 10;
const bridge = { excessCash: 40, investments: 40, debt: 310, preferred: 0, nci: 0, otherClaims: 0 };
const keystone = (): ValueFromFcfsInput => ({ fcfs: [70, 75, 80, 85, 90], wacc: 0.09, g: 0.03, exitMultiple: 8, ebitdaN: 190, bridge, dilutedShares: 50, price: 18 });

describe("required valuation regressions A–E", () => {
  test("A: EBIT 400, taxRate 25%, D&A 90, CapEx 120, dNWC +30", () => {
    expect(round1(fcff({ ebit: 400, taxRate: 0.25, da: 90, capex: 120, deltaNwc: 30 }))).toBe(240.0);
  });
  test("B: NOPAT and FCF with rising NWC", () => {
    expect(nopat({ ebit: 150, taxRate: 0.25 })).toBe(112.5);
    expect(fcff({ ebit: 150, taxRate: 0.25, da: 50, capex: 80, deltaNwc: 15 })).toBe(67.5);
  });
  test("C: dual terminal values, bridge, cross-checks and market upside", () => {
    const r = valueFromFcfs(keystone());
    expect(round1(r.pv_fcf_sum)).toBe(307.8);
    expect(round1(r.gordon!.terminal_value)).toBe(1545.0);
    expect(round1(r.gordon!.discounted_terminal_value)).toBe(1004.1);
    expect(round1(r.gordon!.enterprise_value)).toBe(1312.0);
    expect(round1(r.gordon!.terminal_pct_of_ev * 100)).toBe(76.5);
    expect(round1(r.exit!.terminal_value)).toBe(1520.0);
    expect(round1(r.exit!.discounted_terminal_value)).toBe(987.9);
    expect(round1(r.exit!.enterprise_value)).toBe(1295.7);
    expect(round1(r.exit!.implied_growth_rate * 100)).toBe(2.9);
    expect(round1(r.gordon!.implied_exit_multiple!)).toBe(8.1);
    expect(r.gordon!.implied_exit_multiple!).toBeCloseTo(8.13, 2);
    expect(r.gordon!.implied_share_price.toFixed(2)).toBe("21.64");
    expect(r.exit!.implied_share_price.toFixed(2)).toBe("21.31");
    expect(round1(r.gordon!.upside_pct!)).toBe(20.2);
    expect(round1(r.exit!.upside_pct!)).toBe(18.4);
    expect(r.pv_fcfs).toHaveLength(5);
    expect(r.tv_methods_differ_over_25pct).toBe(false);
  });
  test("D: zero growth terminal value", () => {
    const r = valueFromFcfs({ ...keystone(), g: 0 });
    expect(round1(r.gordon!.terminal_value)).toBe(1000.0);
    expect(round1(r.gordon!.discounted_terminal_value)).toBe(649.9);
    expect(round1(r.gordon!.enterprise_value)).toBe(957.8);
  });
  test("E: invalid inputs are clear DcfInputError instances and never nonfinite output", () => {
    expect(() => valueFromFcfs({ ...keystone(), g: 0.09 })).toThrow("strictly below WACC");
    expect(() => fcff({ ebit: -1, taxRate: 0.25, da: 0, capex: 0, deltaNwc: 0 })).toThrow("EBIT must be non-negative");
    expect(() => valueFromFcfs({ ...keystone(), dilutedShares: 0 })).toThrow("greater than zero");
    expect(() => valueFromFcfs({ ...keystone(), fcfs: [70, NaN, 80, 85, 90] })).toThrow("finite");
    expect(() => valueFromFcfs({ fcfs: [1], wacc: 0.09, bridge, dilutedShares: 1, ebitdaN: Infinity })).toThrow("finite");
    for (const input of [{ ...keystone(), g: 0.09 }, { ...keystone(), dilutedShares: 0 }]) {
      try { valueFromFcfs(input); } catch (error) { expect(error).toBeInstanceOf(DcfInputError); }
    }
  });
  test("terminal methods flag EV differences strictly above 25%", () => {
    const base = keystone();
    expect(valueFromFcfs({ ...base, exitMultiple: 30 }).tv_methods_differ_over_25pct).toBe(true);
    expect(valueFromFcfs({ ...base, exitMultiple: 8.13 }).tv_methods_differ_over_25pct).toBe(false);
  });
  test("sensitivity cells are per-share full recalculations centered on base", () => {
    const base = keystone();
    const s = valueSensitivity(base);
    [0.08, 0.085, 0.09, 0.095, 0.1].forEach((v, i) => expect(s.wacc_values[i]).toBeCloseTo(v, 12));
    [0.02, 0.025, 0.03, 0.035, 0.04].forEach((v, i) => expect(s.growth_values[i]).toBeCloseTo(v, 12));
    expect(s.cells[2]?.[2]).toBe(valueFromFcfs(base).gordon!.implied_share_price);
    expect(s.exit_multiples).toEqual([6, 7, 8, 9, 10]);
    expect(s.exit_multiple_cells[2]).toBe(valueFromFcfs(base).exit!.implied_share_price);
  });
  test("synthetic rating uses coverage spreads and never interest expense / debt", () => {
    expect(syntheticRating(9).rating).toBe("AAA");
    expect(syntheticRating(3).spread).toBe(0.0225);
    expect(syntheticRating(-1).rating).toBe("D");
  });
});
