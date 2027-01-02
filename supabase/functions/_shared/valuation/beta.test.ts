import { describe, expect, test } from "bun:test";
import { decisiveRawBeta, blume, regressBeta, relever, selectBeta, usableLeverage, unlever } from "./beta.ts";

const raw = (beta: number, se = 0.1) => ({ beta, standard_error: se, r_squared: 0.5, observations: 60 });
const peers = [{ ticker: "A", beta: 1.2, debt_to_equity: 0.1 }, { ticker: "B", beta: 1.5, debt_to_equity: 0 }, { ticker: "C", beta: 1.0, debt_to_equity: 0.5 }];

describe("beta", () => {
  test("Blume adjustment is 0.67 × raw + 0.33", () => { expect(blume(2.37)).toBeCloseTo(1.9179, 6); expect(blume(1)).toBeCloseTo(1, 9); });
  test("unlever/relever round-trips (Hamada)", () => { expect(relever(unlever(1.4, 0.3, 0.21), 0.3, 0.21)).toBeCloseTo(1.4, 9); });
  test("regression recovers a known slope", () => {
    const m = [100], s = [100];
    for (let i = 0; i < 60; i++) { const r = Math.sin(i) * 0.05; m.push(m[i] * (1 + r)); s.push(s[i] * (1 + 1.5 * r + (i % 2 ? 0.001 : -0.001))); }
    const b = regressBeta(s, m)!; expect(b.beta).toBeCloseTo(1.5, 1); expect(b.observations).toBe(60);
  });
  test("raw beta in range with low error uses Blume-adjusted", () => {
    const s = selectBeta({ raw: raw(1.1), raw_source: "x", peers, company_debt_to_equity: 0.05 })!;
    expect(s.used).toBe("blume_adjusted"); expect(s.value).toBeCloseTo(0.67 * 1.1 + 0.33, 9);
  });
  test("raw beta above 2.0 uses bottom-up median relevered at company D/E", () => {
    const s = selectBeta({ raw: raw(2.37), raw_source: "x", peers, company_debt_to_equity: 0.01 })!;
    const med = [1.2 / (1 + 0.79 * 0.1), 1.5, 1.0 / (1 + 0.79 * 0.5)].sort((a, b) => a - b)[1];
    expect(s.used).toBe("bottom_up"); expect(s.value).toBeCloseTo(med * (1 + 0.79 * 0.01), 9);
  });
  test("high standard error uses bottom-up", () => { expect(selectBeta({ raw: raw(1.1, 0.4), raw_source: "x", peers, company_debt_to_equity: 0 })!.used).toBe("bottom_up"); });
  test("raw beta below 0.4 uses bottom-up", () => { expect(selectBeta({ raw: raw(0.3), raw_source: "x", peers, company_debt_to_equity: 0 })!.used).toBe("bottom_up"); });
  test("without enough peers falls back to Blume and says why", () => {
    const s = selectBeta({ raw: raw(2.37), raw_source: "x", peers: peers.slice(0, 2), company_debt_to_equity: 0 })!;
    expect(s.used).toBe("blume_adjusted"); expect(s.reason).toContain("bottom-up unavailable");
  });
});

test("skipping unavailable leverage preserves both beta methods and diagnostics",()=>{
  const candidates=[...peers,...[null,-1,NaN,Infinity].map((debt_to_equity,i)=>
    ({ticker:"X"+i,beta:1.75,debt_to_equity}))];
  expect(candidates.filter(p=>usableLeverage(p.debt_to_equity))).toEqual(peers);
  for(const company_debt_to_equity of [null,-1,0,0.25]){
    for(const estimate of [null,raw(1.2),raw(1.2,1.5)]){
      const params={raw:estimate,raw_source:"replay",company_debt_to_equity};
      const eligible=usableLeverage(company_debt_to_equity)
        ? candidates.filter(p=>usableLeverage(p.debt_to_equity)) : [];
      expect(selectBeta({...params,peers:eligible})).toEqual(selectBeta({...params,peers:candidates}));
    }
  }
});

test("skip scheduled peer charts only when the same beta wins with or without peers",()=>{
  for(const b of [raw(0.4,0.25),raw(1.2),raw(2,0.25)]){
    expect(decisiveRawBeta(b)).toBe(true);
    const args={raw:b,raw_source:"sample",peers,company_debt_to_equity:0.3};
    expect(selectBeta(args)?.used).toBe("blume_adjusted");
    expect(selectBeta(args)?.value).toBe(selectBeta({...args,peers:[]})?.value);
  }
  for(const b of [null,raw(0.39),raw(2.01),raw(1.2,0.251),raw(NaN),raw(1.1,NaN)])
    expect(decisiveRawBeta(b)).toBe(false);
});
