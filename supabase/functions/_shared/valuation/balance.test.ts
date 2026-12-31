import { expect, test } from "bun:test";
import { balancedTarget, opinionScore } from "./balance.ts";
import { toPublicValuation } from "./public.ts";
import type { AnalystInput } from "./engine.ts";

const now = "2026-12-31T12:00:00Z";
const targets = { mean: 120, low: 100, high: 140, count: 9 };
const a: AnalystInput = { source: "fixture", recommendation: null, targets, retrieved_at: now };
const run = (patch: Partial<typeof targets>) => balancedTarget(100,100,{...a,targets:{...targets,...patch}},now)!;
test("baseline leaves most weight with peers and does not round inputs", () => {
  const b = run({});
  expect(b.target).toBe(108);
  expect(b.analyst_weight).toBe(0.4);
  expect(b.upside).toBeCloseTo(0.08);
  expect(balancedTarget(120,100,{...a,targets:{...targets,mean:100}},now)?.target).toBe(112);
});
test("limited coverage, wide or missing ranges and model disagreement reduce weight", () => {
  expect(run({count:3}).target).toBe(104);
  expect(run({low:70}).analyst_weight).toBe(0.2);
  expect(run({high:null}).analyst_weight).toBe(0.2);
  expect(run({mean:135,low:120,high:145}).analyst_weight).toBe(0.2);
});
test("no blend can fabricate a peer target, amplify an extreme move or override bad data", () => {
  expect(balancedTarget(null,100,a,now)).toBeNull();
  expect(balancedTarget(139,100,{...a,targets:{...targets,mean:150,high:155}},now)?.target).toBe(139);
  expect(balancedTarget(143,100,a,now)?.target).toBeCloseTo(133.8);
  for(const patch of [{count:2},{mean:Infinity},{count:3.5},{low:130},{high:115},{low:0},{mean:200,high:210}]){
    expect(run(patch).analyst_weight).toBe(0);
  }
  expect(balancedTarget(100,100,{...a,targets:null},now)?.target).toBe(100);
});
test("require a known retrieval no later than valuation and at most 48 hours old",()=>{
  for(const retrieved_at of [null,"invalid","2027-01-01","2026-12-29T11:59:59Z"]){
    expect(balancedTarget(100,100,{...a,retrieved_at},now)?.analyst_weight).toBe(0);
  }
  expect(balancedTarget(100,100,{...a,retrieved_at:"2026-12-29T12:00:00Z"},now)?.target).toBe(108);
});
test("rating mix has no impact on pricing and rejects stale, thin or corrupt data",()=>{
  const r = {period:"2026-12-01",strong_buy:4,buy:2,hold:2,sell:1,strong_sell:1};
  expect(opinionScore(r,now)).toBeCloseTo(3.7);
  expect(opinionScore({...r,period:"2026-08-01"},now)).toBeNull();
  expect(opinionScore({...r,sell:-1},now)).toBeNull();
  expect(opinionScore({...r,strong_buy:0,buy:0,hold:0},now)).toBeNull();
  expect(balancedTarget(100,100,{...a,recommendation:r},now)).toEqual(run({}));
});
test("public responses whitelist the summary and hide it for a pending review",()=>{
  const row={peer_target_12m:100,balanced_12m:{...run({}),private:42}, analyst_score:3.7};
  expect(toPublicValuation(row).balanced_12m).toEqual(run({}));
  expect(toPublicValuation({...row,peer_target_12m:null}).balanced_12m).toBeNull();
  expect(toPublicValuation({...row,review:{required:true,status:"pending"}}).balanced_12m).toBeUndefined();
});
