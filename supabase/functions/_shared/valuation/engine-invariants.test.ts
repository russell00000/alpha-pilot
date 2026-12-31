import { describe, expect, test } from "bun:test";
import { buildValuation, type DcfRunner, type ValuationInput } from "./engine.ts";
import type { YearRow } from "./classify.ts";
import { SCENARIOS } from "./config.ts";

/**
 * Property test: build a few thousand synthetic but *coherent* companies and assert the
 * invariants a valuation must satisfy whatever the inputs. The point is not any single
 * company -- it is that no combination of plausible inputs produces a NaN price, an
 * inverted scenario ladder, or a negative fair value.
 *
 * The generator is seeded, so this is deterministic: it cannot flake, and a failure can be
 * reproduced from the reported seed.
 */
const years = (revenues: number[], margins: number[], fcfs: number[]): YearRow[] =>
  revenues.map((revenue, i) => ({ fiscal_year: 2025 - i, period_end: `${2025 - i}-12-31`, revenue, ebit: revenue * margins[i], fcf: fcfs[i] }));

const fakeDcf: DcfRunner = (p) => {
  const g = 0.08 + p.revenue_growth_shift, wacc = 0.09 + p.wacc_adjustment;
  return {
    gordon_per_share: 100 * p.margin_factor * (1 + g) / (wacc - 0.025) * 0.065,
    gordon_tv_pct: 0.7,
    exit_per_share: p.exit_multiple === null ? null : p.exit_multiple * 6 * p.margin_factor,
    exit_tv_pct: 0.72, wacc, base_revenue_growth: 0.08, assumptions: { revenue_growth_rate: g, wacc },
  };
};

let seed = 99991;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
const SICS = [3571, 2911, 6020, 6798, 7372, 1311, 3674, 5812, 4813, 8742] as const;

const mkPeer = (t: string) => ({
  ticker: t, market_cap: between(1, 1e6),
  pe_ttm: between(8, 40), forward_pe: between(7, 35), pb: between(1, 12),
  ev_ebitda: between(6, 25), ev_sales: rnd() < 0.7 ? between(0.2, 30) : null,
  p_ffo: rnd() < 0.3 ? between(3, 80) : null, p_fcf: rnd() < 0.5 ? between(4, 90) : null,
  pe_mid: rnd() < 0.5 ? between(3, 80) : null, ev_ebitda_mid: rnd() < 0.5 ? between(2, 60) : null,
  revenue_growth: between(-0.1, 0.5), ebit_margin: between(0.05, 0.45),
  finnhub_beta: rnd() < 0.7 ? between(0.2, 3) : null,
  debt_to_equity_market: rnd() < 0.6 ? between(0, 4) : null,
});

/** A coherent company: one growth regime, margins consistent with it. */
function randomInput(): ValuationInput {
  const regime = pick(["steady", "growth", "flat", "cyclical"] as const);
  const rev = [1000];
  for (let i = 1; i < 5; i++) {
    const g = regime === "steady" ? between(0.05, 0.12) : regime === "growth" ? between(0.20, 0.45)
      : regime === "flat" ? between(-0.02, 0.04) : between(-0.35, 0.45);
    rev.unshift(rev[0] * (1 + g)); // newest first, which is what years() expects
  }
  const mBase = between(0.08, 0.35);
  const margins = Array.from({ length: 5 }, () => regime === "cyclical"
    ? Math.max(0.01, mBase + between(-0.12, 0.12)) : Math.max(0.02, mBase + between(-0.02, 0.02)));
  const eps = between(1, 20), ebitda = between(60, 400);
  return {
    ticker: "FUZZ", company_name: "Fuzz Co", as_of: "2026-12-31T00:00:00Z",
    price: between(10, 400), price_as_of: null, price_source: "test",
    sic: pick(SICS), sic_description: null,
    years: years(rev, margins, rev.map((r) => r * between(0.04, 0.18))),
    diluted_shares: between(5, 300), net_claims: between(-100, 300),
    target: { eps_ttm: eps, forward_eps: eps * between(0.8, 1.4), bvps: between(5, 90),
      ebitda_ttm: ebitda, sales_ttm: rev[0], ffo_per_share: between(1, 15), mid_cycle_ebitda: ebitda * between(0.7, 1.1) },
    peers: Array.from({ length: 4 + Math.floor(rnd() * 14) }, (_, i) => mkPeer(`P${i}`)),
    dcf: fakeDcf, beta: between(0.4, 2.2), volatility_1y: between(0.15, 0.8),
    analyst: { recommendation: null, targets: null, targets_reason: null, source: "test" },
    data_sources: [], risk_free_rate: between(0.02, 0.055),
    equity_risk_premium: { rate: between(0.04, 0.07), as_of: null, source: "test", fallback: false },
  } as ValuationInput;
}

const RUNS = 2000;

describe("buildValuation invariants over generated companies", () => {
  // One pass, many assertions: regenerating per test would cost 6x the runtime.
  const results: { input: ValuationInput; out: ReturnType<typeof buildValuation>; seed: number }[] = [];
  const failures: string[] = [];
  const types = new Map<string, number>();
  let valued = 0;

  for (let i = 0; i < RUNS; i++) {
    const s = seed;
    const input = randomInput();
    try {
      const out = buildValuation(input);
      results.push({ input, out, seed: s });
      types.set(out.classification.type, (types.get(out.classification.type) ?? 0) + 1);
      if (out.fair_value !== null) valued++;
    } catch (e) {
      failures.push(`threw at seed ${s}: ${(e as Error).message}`);
    }
  }

  test("no input throws", () => {
    expect(failures).toEqual([]);
  });

  test("no result contains NaN or Infinity", () => {
    const bad = results.filter((r) => /:\s*-?(NaN|Infinity)/.test(JSON.stringify(r.out)))
      .map((r) => `seed ${r.seed} (${r.out.classification.type})`);
    expect(bad).toEqual([]);
  });

  test("the scenario ladder is never inverted", () => {
    const bad: string[] = [];
    for (const { out, seed: s } of results) {
      const { bear, base, bull } = out.scenarios;
      if (bear.value !== null && base.value !== null && bear.value > base.value) bad.push(`seed ${s}: bear ${bear.value} > base ${base.value}`);
      if (base.value !== null && bull.value !== null && base.value > bull.value) bad.push(`seed ${s}: base ${base.value} > bull ${bull.value}`);
    }
    expect(bad).toEqual([]);
  });

  test("a fair value, when produced, is positive", () => {
    const bad = results.filter((r) => r.out.fair_value !== null && !(r.out.fair_value > 0))
      .map((r) => `seed ${r.seed}: ${r.out.fair_value}`);
    expect(bad).toEqual([]);
  });

  test("no method is used with a non-positive value per share", () => {
    const bad: string[] = [];
    for (const { out, seed: s } of results) {
      for (const m of out.methods) {
        if (m.status === "used" && m.value_per_share !== null && !(m.value_per_share > 0)) bad.push(`seed ${s}: ${m.id} = ${m.value_per_share}`);
      }
    }
    expect(bad).toEqual([]);
  });

  test("weights of used methods sum to 1", () => {
    const bad: string[] = [];
    for (const { out, seed: s } of results) {
      const used = out.methods.filter((m) => m.status === "used" && m.weight > 0);
      if (!used.length) continue;
      const total = used.reduce((n, m) => n + m.weight, 0);
      if (Math.abs(total - 1) > 1e-9) bad.push(`seed ${s}: weights total ${total}`);
    }
    expect(bad).toEqual([]);
  });

  test("the reported peer percentile matches the one actually used", () => {
    // SCENARIOS[n].peer_quantile is reported to the reader as peer_multiple_percentile, but
    // nothing reads it: the relative methods take peer p25 / median / p75 positionally. The
    // two agree today. If someone retunes the config expecting the spread to move, this
    // fails and says so, rather than publishing an assumption the engine did not use.
    expect(SCENARIOS.bear.peer_quantile).toBe(0.25);
    expect(SCENARIOS.base.peer_quantile).toBe(0.5);
    expect(SCENARIOS.bull.peer_quantile).toBe(0.75);

    // And the value reported on a real result is that same figure, per scenario.
    const withValue = results.find((r) => r.out.fair_value !== null);
    expect(withValue).toBeDefined();
    for (const n of ["bear", "base", "bull"] as const) {
      expect(withValue!.out.scenarios[n].assumptions.peer_multiple_percentile).toBe(SCENARIOS[n].peer_quantile);
    }
  });

  // Guards the test itself: a generator that drifts into producing only "Insufficient data",
  // or only one company type, would pass every assertion above while testing nothing.
  test("the generator still exercises the engine", () => {
    expect(valued / RUNS).toBeGreaterThan(0.25);
    for (const t of ["cyclical", "stable_compounder", "high_growth", "financial", "reit"]) {
      expect(types.get(t) ?? 0).toBeGreaterThan(0);
    }
  });
});
