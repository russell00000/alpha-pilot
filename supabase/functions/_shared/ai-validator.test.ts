import { describe, expect, test } from "bun:test";
import { allowedNumbers, coerceSections, dropOffending, extractNumbers, numberAllowed, sentenceProblems } from "./ai-validator.ts";

const facts = { fair_value: "$229.72", upside_vs_price: "+52.6%", dcf: { wacc: "9.36%" }, methods: [{ value_per_share: "$1,014.20", weight: "60%" }],
  multiple: "30.5x", headline: "Chipmaker posts $57 billion quarter", beta: "1.85" };
const allowed = allowedNumbers(facts);

describe("number validator", () => {
  test("accepts numbers from the input in page formats", () => {
    for (const s of ["$229.72", "+52.6%", "52.6%", "9.36%", "$1,014.20", "60%", "30.5x", "$57 billion", "1.85", "$230"])
      for (const t of extractNumbers(s)) expect(numberAllowed(t, allowed)).toBe(true);
  });
  test("rejects numbers not in the input", () => {
    for (const s of ["$250.00", "48%", "31.2x", "$12 billion", "2.40"]) for (const t of extractNumbers(s)) expect(numberAllowed(t, allowed)).toBe(false);
  });
  test("small counts are wording, not data", () => {
    expect(sentenceProblems("Our 5-year model uses 3 methods.", allowed, "Undervalued", false)).toEqual([]);
  });
});

describe("wording rules", () => {
  test("flags ratings, invented targets, guarantees and other verdict wording", () => {
    expect(sentenceProblems("We rate it a Strong Buy.", allowed, "Undervalued", false).length).toBeGreaterThan(0);
    expect(sentenceProblems("Our price target is high.", allowed, "Undervalued", false).length).toBeGreaterThan(0);
    expect(sentenceProblems("Returns are guaranteed.", allowed, "Undervalued", false).length).toBeGreaterThan(0);
    expect(sentenceProblems("The stock looks overvalued.", allowed, "Undervalued", false).length).toBeGreaterThan(0);
    expect(sentenceProblems("We see it as Undervalued at $229.72.", allowed, "Undervalued", false)).toEqual([]);
  });
  test("drops only offending sentences after a failed retry", () => {
    const s = coerceSections({ summary: "Fair value is $229.72. It could reach $400.00.", bull_case: ["Investors may buy more."], bear_case: [],
      key_drivers_and_risks: [], what_the_valuation_assumes: [], what_would_change_our_view: [] })!;
    const { sections, dropped } = dropOffending(s, allowed, "Undervalued", false);
    expect(sections.summary).toBe("Fair value is $229.72.");
    expect(sections.bull_case).toEqual([]);
    expect(dropped.length).toBe(2);
  });
});
