import { expect,test } from "bun:test";
import { BudgetWait,budgetGuard,freshInput,PEER_INPUT_TTL_MS } from "./validation-budget.ts";
test("missing, future and expired peer inputs are rejected at the TTL boundary",()=>{
  const now=Date.parse("2026-12-30T12:00:00Z");
  // The TTL outlives a full 22-hour refresh pass so peers stay warm across it.
  expect(PEER_INPUT_TTL_MS).toBe(26*3600000);
  const expired=new Date(now-PEER_INPUT_TTL_MS).toISOString();
  const justInside=new Date(now-PEER_INPUT_TTL_MS+1000).toISOString();
  for (const stamp of [null,"bad","2026-12-30T12:01:00Z",expired])
    expect(freshInput(stamp,now)).toBe(false);
  expect(freshInput(justInside,now)).toBe(true);
  // Six hours used to be the limit; it is well inside now.
  expect(freshInput("2026-12-30T06:00:00Z",now)).toBe(true);
});
test("a full budget is waited out, not fatal: room that appears is used",async()=>{
  // Refused twice, then room appears. The run continues instead of being discarded.
  let claims=0; const slept:number[]=[];
  const reserve=budgetGuard(async()=>++claims>2,{sleep:async ms=>{slept.push(ms);}});
  await reserve("market");
  expect(claims).toBe(3);
  expect(slept).toEqual([1000,1000]);
});
test("waiting is bounded across the whole run, not per call",async()=>{
  // 95s of request timeout upstream, so the run may only ever pause 30s in total.
  let slept=0;
  const reserve=budgetGuard(async()=>false,{sleep:async ms=>{slept+=ms;}});
  await expect(reserve("market")).rejects.toBeInstanceOf(BudgetWait);
  expect(slept).toBe(30000);
  // and a second call does not buy another 30 seconds -- the run is already spent.
  await expect(reserve("estimates")).rejects.toBeInstanceOf(BudgetWait);
  expect(slept).toBe(30000);
});
test("once the allowance is gone the worker cannot spend more budget",async()=>{
  let claims=0;
  const reserve=budgetGuard(async()=>++claims<=1,{totalWaitMs:0});
  await reserve("market");
  await expect(reserve("market")).rejects.toBeInstanceOf(BudgetWait);
  await expect(reserve("estimates")).rejects.toBeInstanceOf(BudgetWait);
  expect(claims).toBe(2);
});
test("news invalidates snapshots started before the event was recorded",()=>{
  const now=Date.parse("2026-12-30T12:00:00Z");
  const event="2026-12-30T11:00:00Z";
  expect(freshInput("2026-12-30T10:59:59Z",now,event)).toBe(false);
  expect(freshInput(event,now,event)).toBe(false);
  expect(freshInput("2026-12-30T11:00:01Z",now,event)).toBe(true);
});
