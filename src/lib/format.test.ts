import { describe, expect, test } from "bun:test";
import { fmtCompactMoney, fmtMoney, fmtMultiple, fmtPct, fmtPerShare, fmtSignedPct } from "./format.ts";

const DASH = "\u2014";       // em dash, used for "no value"
const MINUS = "\u2212";      // true minus sign, not a hyphen

describe("fmtMoney", () => {
  test("the documented example round-trips", () => {
    expect(fmtMoney(-1234567000)).toBe("($1,234.6m)");
  });
  test("defaults to millions with one decimal and thousands separators", () => {
    expect(fmtMoney(1234567000)).toBe("$1,234.6m");
  });
  test("honours the unit", () => {
    expect(fmtMoney(1500, "k")).toBe("$1.5k");
    expect(fmtMoney(2e9, "b", 2)).toBe("$2.00bn");
    expect(fmtMoney(1234.5, "raw", 2)).toBe("$1,234.50");
  });
  test("zero is not negative, so it takes no parentheses", () => {
    expect(fmtMoney(0)).toBe("$0.0m");
  });
});

describe("absent values never render as a number", () => {
  // Every one of these would otherwise reach a reader as "$NaN" or "0".
  const absent = [null, undefined, NaN, Infinity, -Infinity];
  for (const v of absent) {
    test(`${String(v)} renders as an em dash`, () => {
      expect(fmtMoney(v)).toBe(DASH);
      expect(fmtPct(v)).toBe(DASH);
      expect(fmtMultiple(v)).toBe(DASH);
      expect(fmtPerShare(v)).toBe(DASH);
      expect(fmtSignedPct(v)).toBe(DASH);
      expect(fmtCompactMoney(v)).toBe(DASH);
    });
  }
});

describe("fmtPct", () => {
  test("takes a ratio, not a percentage", () => {
    expect(fmtPct(0.0937)).toBe("9.4%");
    expect(fmtPct(1)).toBe("100.0%");
  });
  test("respects the decimal count", () => {
    expect(fmtPct(0.12345, 2)).toBe("12.35%");
  });
});

describe("fmtSignedPct", () => {
  test("signs a gain and a loss, and leaves zero unsigned", () => {
    expect(fmtSignedPct(0.153)).toBe("+15.3%");
    expect(fmtSignedPct(-0.02)).toBe(`${MINUS}2.0%`);
    expect(fmtSignedPct(0)).toBe("0.0%");
  });
  test("uses a true minus sign rather than a hyphen", () => {
    // A hyphen here reads as a dash at these weights; the typography is deliberate.
    expect(fmtSignedPct(-0.02).startsWith("-")).toBe(false);
    expect(fmtSignedPct(-0.02).charCodeAt(0)).toBe(0x2212);
  });
});

describe("fmtMultiple and fmtPerShare", () => {
  test("multiples", () => {
    expect(fmtMultiple(8.123)).toBe("8.1x");
    expect(fmtMultiple(-2.5)).toBe("-2.5x");
  });
  test("per-share always shows two decimals, negatives in parentheses", () => {
    expect(fmtPerShare(21.639)).toBe("$21.64");
    expect(fmtPerShare(5)).toBe("$5.00");
    expect(fmtPerShare(-1234.5)).toBe("($1,234.50)");
  });
});

describe("fmtCompactMoney", () => {
  test("picks the unit from the magnitude", () => {
    expect(fmtCompactMoney(2.41e12)).toBe("$2.41T");
    expect(fmtCompactMoney(3.4e9)).toBe("$3.40B");
    expect(fmtCompactMoney(7.5e6)).toBe("$7.50M");
  });
  test("negatives take parentheses", () => {
    expect(fmtCompactMoney(-5e9)).toBe("($5.00B)");
  });
  test("switches unit exactly at the boundary, not above it", () => {
    expect(fmtCompactMoney(1e9)).toBe("$1.00B");
    expect(fmtCompactMoney(1e9 - 1)).toBe("$1000.00M");
  });
  test("below a million it has no suffix and no thousands separators", () => {
    // Documents current behaviour: unlike fmtMoney this path uses toFixed, so
    // a sub-million figure renders unseparated. Market caps are rarely this
    // small, but worth pinning so a change is deliberate.
    expect(fmtCompactMoney(999999)).toBe("$999999.00");
  });
});
