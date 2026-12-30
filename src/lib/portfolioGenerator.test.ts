import { describe, expect, test } from "bun:test";
import { generatePortfolioRecommendation } from "./portfolioGenerator.ts";
import type { AssessmentData } from "../components/InvestmentAssessment.tsx";

const RISK = ["conservative", "moderate", "aggressive", "very_aggressive"];
const TIMELINE = ["less_than_1_year", "1_to_3_years", "3_to_5_years", "5_to_10_years", "more_than_10_years"];
const STABILITY = ["very_stable", "stable", "somewhat_unstable", "unstable"];
const GOAL = ["emergency_fund", "short_term", "income", "retirement", "wealth_building"];

/** A date of birth that makes the subject exactly `age` today, whenever today is. */
const dobForAge = (age: number): string => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - age);
  d.setDate(d.getDate() - 1); // clear of birthday-today edge cases
  return d.toISOString().slice(0, 10);
};

const answers = (over: Partial<AssessmentData> = {}): AssessmentData => ({
  dateOfBirth: dobForAge(35),
  investmentAmount: 10000,
  recurringInvestment: false,
  riskTolerance: "moderate",
  investmentGoal: "retirement",
  investmentTimeline: "5_to_10_years",
  investmentExperience: "some",
  incomeStability: "stable",
  ...over,
});

/** Every combination of the four scored questions, at three ages. */
function* everyProfile() {
  for (const age of [22, 45, 68]) {
    for (const riskTolerance of RISK) {
      for (const investmentTimeline of TIMELINE) {
        for (const incomeStability of STABILITY) {
          for (const investmentGoal of GOAL) {
            yield answers({ dateOfBirth: dobForAge(age), riskTolerance, investmentTimeline, incomeStability, investmentGoal });
          }
        }
      }
    }
  }
}

describe("generatePortfolioRecommendation", () => {
  test("the asset allocation always sums to 100%", () => {
    for (const p of everyProfile()) {
      const { allocation: a } = generatePortfolioRecommendation(p);
      const sum = a.stocks + a.bonds + a.cash + a.alternatives;
      if (sum !== 100) {
        throw new Error(`allocation summed to ${sum} for ${p.riskTolerance}/${p.investmentTimeline}/${p.incomeStability}/${p.investmentGoal}`);
      }
    }
    expect(true).toBe(true);
  });

  test("the recommended funds always sum to 100% too", () => {
    // selectFunds splits each sleeve with Math.round, so this is where a
    // rounding error would show up as a portfolio that does not add up.
    for (const p of everyProfile()) {
      const { funds, allocation } = generatePortfolioRecommendation(p);
      const sum = funds.reduce((s, f) => s + f.allocation, 0);
      if (sum !== 100) {
        const detail = funds.map((f) => `${f.symbol}:${f.allocation}`).join(" ");
        throw new Error(`funds summed to ${sum} (${detail}) for allocation ${JSON.stringify(allocation)}`);
      }
    }
    expect(true).toBe(true);
  });

  test("no fund is ever recommended at zero or negative weight", () => {
    for (const p of everyProfile()) {
      for (const f of generatePortfolioRecommendation(p).funds) {
        if (f.allocation <= 0) throw new Error(`${f.symbol} recommended at ${f.allocation}%`);
      }
    }
    expect(true).toBe(true);
  });

  test("every fund carries the fields the UI renders", () => {
    for (const f of generatePortfolioRecommendation(answers()).funds) {
      expect(typeof f.symbol).toBe("string");
      expect(f.symbol.length).toBeGreaterThan(0);
      expect(typeof f.name).toBe("string");
      expect(typeof f.category).toBe("string");
      expect(f.expenseRatio).toMatch(/^\d+\.\d+%$/);
      expect(typeof f.description).toBe("string");
    }
  });

  test("only one of the five allocation bands is ever produced", () => {
    const seen = new Set<string>();
    for (const p of everyProfile()) {
      const a = generatePortfolioRecommendation(p).allocation;
      seen.add(`${a.stocks}/${a.bonds}/${a.cash}/${a.alternatives}`);
    }
    expect([...seen].sort()).toEqual([
      "15/55/25/5",
      "30/45/15/10",
      "50/30/10/10",
      "70/15/5/10",
      "85/5/2/8",
    ].sort());
  });

  test("risk tolerance moves equity in the right direction", () => {
    const equity = (riskTolerance: string) =>
      generatePortfolioRecommendation(answers({ riskTolerance })).allocation.stocks;
    expect(equity("conservative")).toBeLessThan(equity("moderate"));
    expect(equity("moderate")).toBeLessThanOrEqual(equity("aggressive"));
    expect(equity("aggressive")).toBeLessThanOrEqual(equity("very_aggressive"));
  });

  test("a shorter horizon never produces more equity than a longer one", () => {
    const equity = (investmentTimeline: string) =>
      generatePortfolioRecommendation(answers({ investmentTimeline, riskTolerance: "aggressive" })).allocation.stocks;
    const series = TIMELINE.map(equity);
    for (let i = 1; i < series.length; i++) {
      expect(series[i]).toBeGreaterThanOrEqual(series[i - 1]);
    }
  });

  test("age reduces equity, all else equal", () => {
    const equity = (age: number) =>
      generatePortfolioRecommendation(answers({ dateOfBirth: dobForAge(age) })).allocation.stocks;
    expect(equity(25)).toBeGreaterThanOrEqual(equity(45));
    expect(equity(45)).toBeGreaterThanOrEqual(equity(68));
  });

  test("an emergency fund is never put mostly in equities", () => {
    // Even for the most risk-hungry answers, money labelled as an emergency
    // fund should not end up in an aggressive book.
    const a = generatePortfolioRecommendation(answers({
      investmentGoal: "emergency_fund",
      riskTolerance: "very_aggressive",
      investmentTimeline: "less_than_1_year",
      dateOfBirth: dobForAge(25),
    })).allocation;
    expect(a.stocks).toBeLessThanOrEqual(50);
  });

  test("the income goal is served with a dividend fund where there is room", () => {
    const funds = generatePortfolioRecommendation(answers({
      investmentGoal: "income", riskTolerance: "aggressive", investmentTimeline: "more_than_10_years",
    })).funds;
    expect(funds.some((f) => f.category === "Dividend ETF")).toBe(true);
  });

  test("the rationale is prose that names the inputs, not a stub", () => {
    const r = generatePortfolioRecommendation(answers({ dateOfBirth: dobForAge(41) })).rationale;
    expect(r.length).toBeGreaterThan(120);
    expect(r).toContain("41");
    expect(r).not.toContain("undefined");
    expect(r).not.toContain("NaN");
  });
});
