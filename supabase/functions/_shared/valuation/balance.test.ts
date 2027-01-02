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
test("thin analyst data reduces weight; disagreement with solid data does not", () => {
  // A thin or ragged series is a reason to lean on it less. These all stay cautious.
  expect(run({count:3}).target).toBe(104);
  expect(run({low:70}).analyst_weight).toBe(0.2);
  expect(run({high:null}).analyst_weight).toBe(0.2);
  // Disagreement used to be treated the same way and dropped this to 0.2. It is a
  // different signal: nine opinions in a tight range are not less trustworthy because
  // our model happens to disagree with them, so the weight stays at the baseline.
  expect(run({mean:135,low:120,high:145}).analyst_weight).toBe(0.4);
});
test("a wide gap against solid consensus raises the weight instead of abandoning the blend", () => {
  // The case this exists for: our peer model is the outlier at 160 against a price of
  // 100, and the street sits at 105. |160/105-1| = 52%, past wideGap. The blend used to
  // be abandoned here and we published 160 -- 60% above the price, uncorrected. The mean
  // now carries 0.6 and pulls the estimate back to 127.
  const street = { mean: 105, low: 95, high: 115, count: 9 };
  const wide = balancedTarget(160, 100, { ...a, targets: street }, now)!;
  expect(wide.analyst_weight).toBe(0.6);
  expect(wide.target).toBeCloseTo(127, 6);            // 160 + 0.6 × (105 − 160)
  expect(wide.reason).toContain("over 40%");
  // Inside wideGap the baseline still applies: peer 140 vs mean 105 is a 33% gap.
  expect(balancedTarget(140, 100, { ...a, targets: street }, now)?.analyst_weight).toBe(0.4);
  // Thin coverage still wins over disagreement -- three opinions stay cautious.
  expect(balancedTarget(160, 100, { ...a, targets: { ...street, count: 3 } }, now)?.analyst_weight).toBe(0.2);
  // And guardedBlend still refuses a blend that would push further from the price than
  // the peer estimate already was: peer at the price, mean 80% above it, no blend.
  expect(run({ mean: 180, low: 170, high: 190 }).analyst_weight).toBe(0);
});
test("no blend can fabricate a peer target, amplify an extreme move or override bad data", () => {
  expect(balancedTarget(null,100,a,now)).toBeNull();
  expect(balancedTarget(139,100,{...a,targets:{...targets,mean:150,high:155}},now)?.target).toBe(139);
  expect(balancedTarget(143,100,a,now)?.target).toBeCloseTo(133.8);
  for(const patch of [{count:2},{mean:Infinity},{count:3.5},{low:130},{high:115},{low:0}]){
    expect(run(patch).analyst_weight).toBe(0);
  }
  // {mean:200,high:210} is a 55%-wide range, which is thin data and worth the cautious
  // 0.2 -- exactly like {low:70} above. It used to return 0 only because the >40% gap
  // check short-circuited ahead of the range check. Same data, same weight, now.
  expect(run({mean:200,high:210}).analyst_weight).toBe(0.2);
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
