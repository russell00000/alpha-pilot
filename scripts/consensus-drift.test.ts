import { describe, expect, test } from "bun:test";
import { drift, quantile, summarize } from "./consensus-drift-math.ts";

describe("consensus drift", () => {
  test("drift is signed: above the street is positive, below is negative", () => {
    expect(drift({ ticker: "A", ours: 120, consensus: 100 }).gap).toBeCloseTo(0.2, 9);
    expect(drift({ ticker: "B", ours: 80, consensus: 100 }).gap).toBeCloseTo(-0.2, 9);
    expect(drift({ ticker: "C", ours: 100, consensus: 100 }).gap).toBeCloseTo(0, 9);
  });
  test("quantiles interpolate rather than snapping to the nearest observation", () => {
    expect(quantile([0, 10], 0.5)).toBeCloseTo(5, 9);
    expect(quantile([0, 1, 2, 3], 0.9)).toBeCloseTo(2.7, 9);
    expect(quantile([4], 0.5)).toBeCloseTo(4, 9);
    expect(Number.isNaN(quantile([], 0.5))).toBe(true);
  });
  test("the band counts distance in either direction, and an empty sample fails nothing", () => {
    const pairs = [
      { ticker: "NEAR", ours: 105, consensus: 100 },   //  +5%
      { ticker: "UNDER", ours: 50, consensus: 100 },   // -50%, outside
      { ticker: "OVER", ours: 160, consensus: 100 },   // +60%, outside
      { ticker: "EDGE", ours: 135, consensus: 100 },   // +35%, exactly at the band: inside
    ].map(drift);
    const r = summarize(pairs, 0.35);
    expect(r.n).toBe(4);
    expect(r.outside).toBe(2);                          // EDGE is inside: the band is inclusive
    // ...and that holds despite 135/100-1 being 0.35000000000000009 in binary.
    expect(summarize([drift({ ticker: "EDGE", ours: 135, consensus: 100 })], 0.35).outside).toBe(0);
    expect(r.outsideShare).toBeCloseTo(0.5, 9);
    expect(r.worst[0].ticker).toBe("OVER");             // ranked by magnitude, not sign
    expect(r.worst[1].ticker).toBe("UNDER");
    expect(summarize([], 0.35).outsideShare).toBe(0);
  });
});
