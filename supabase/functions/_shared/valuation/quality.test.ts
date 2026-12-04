import { describe, expect, test } from "bun:test";
import { adjustMultiple, qualityAdjust, qualityFactor } from "./relative.ts";
import { QUALITY } from "./config.ts";

const peers = [
  { multiple: 20, growth: 0.05, margin: 0.15 },
  { multiple: 22, growth: 0.06, margin: 0.18 },
  { multiple: 18, growth: 0.04, margin: 0.12 },
  { multiple: 25, growth: 0.08, margin: 0.20 },
  { multiple: 21, growth: 0.05, margin: 0.16 },
];
const stats = { median: 21, p25: 20, p75: 22 };

describe("quality-adjusted peer multiples", () => {
  test("a peer just like the company gets factor 1", () => {
    expect(qualityFactor("pe_ttm", { growth: 0.05, margin: 0.15 }, { growth: 0.05, margin: 0.15 })).toBeCloseTo(1, 12);
  });
  test("faster growth and higher margin earn a premium; slower/thinner a discount", () => {
    const hi = qualityFactor("pe_ttm", { growth: 0.15, margin: 0.30 }, { growth: 0.05, margin: 0.15 })!;
    const lo = qualityFactor("pe_ttm", { growth: 0.0, margin: 0.08 }, { growth: 0.05, margin: 0.15 })!;
    expect(hi).toBeGreaterThan(1.1); expect(lo).toBeLessThan(0.95);
    const gExp = QUALITY.growth_years * QUALITY.growth_shrink, mExp = QUALITY.margin_exponent.pe_ttm;
    expect(hi).toBeCloseTo(Math.pow(1.15 / 1.05, gExp) * Math.pow(2, mExp), 9);
  });
  test("EV/Sales scales fully with margin; P/B ignores margin", () => {
    const evs = qualityFactor("ev_sales", { growth: 0.05, margin: 0.24 }, { growth: 0.05, margin: 0.20 })!;
    expect(evs).toBeCloseTo(1.2, 9);
    expect(qualityFactor("pb", { growth: 0.05, margin: null }, { growth: 0.05, margin: null })).toBeCloseTo(1, 12);
  });
  test("factors are clamped so one odd peer cannot swing the answer", () => {
    const [lo, hi] = QUALITY.factor_clamp;
    expect(qualityFactor("ev_sales", { growth: 0.4, margin: 0.6 }, { growth: -0.1, margin: 0.03 })).toBe(hi);
    expect(qualityFactor("ev_sales", { growth: -0.1, margin: 0.03 }, { growth: 0.4, margin: 0.6 })).toBe(lo);
  });
  test("growth is clamped before compounding (a one-off +200% year is not trusted)", () => {
    expect(qualityFactor("pb", { growth: 2.0, margin: null }, { growth: 0.05, margin: null }))
      .toBeCloseTo(Math.min(QUALITY.factor_clamp[1], Math.pow(1.4 / 1.05, QUALITY.growth_years * QUALITY.growth_shrink)), 9);
  });
  test("peers without growth or a usable margin are skipped; too few left -> null", () => {
    expect(qualityFactor("pe_ttm", { growth: 0.1, margin: 0.2 }, { growth: null, margin: 0.2 })).toBeNull();
    expect(qualityFactor("pe_ttm", { growth: 0.1, margin: 0.2 }, { growth: 0.1, margin: -0.05 })).toBeNull();
    expect(qualityAdjust("pe_ttm", peers.slice(0, 2), { growth: 0.1, margin: 0.2 })).toBeNull();
  });
  test("a premium company is priced above the plain peer median when the regression is not usable", () => {
    const a = adjustMultiple(peers, { growth: 0.12, margin: 0.30 }, stats, { key: "pe_ttm", quality: true })!;
    expect(a.basis).toBe("quality");
    expect(a.multiple).toBeGreaterThan(stats.median);
    expect(a.p25).toBeLessThanOrEqual(a.multiple); expect(a.p75).toBeGreaterThanOrEqual(a.multiple);
    expect(a.reason).toContain("Quality-adjusted peers");
  });
  test("an average company stays at about the median; quality off keeps the plain median", () => {
    const avg = adjustMultiple(peers, { growth: 0.05, margin: 0.16 }, stats, { key: "pe_ttm", quality: true })!;
    expect(Math.abs(avg.multiple / 21 - 1)).toBeLessThan(0.05);
    const off = adjustMultiple(peers, { growth: 0.12, margin: 0.30 }, stats, { key: "pe_ttm", quality: false })!;
    expect(off.basis).toBe("median"); expect(off.multiple).toBe(21);
  });
  test("missing company growth/margin keeps the plain median", () => {
    expect(adjustMultiple(peers, { growth: null, margin: 0.3 }, stats, { key: "pe_ttm", quality: true })!.basis).toBe("median");
  });
});
