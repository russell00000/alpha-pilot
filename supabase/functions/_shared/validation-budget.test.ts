import { expect,test } from "bun:test";
import { BudgetWait,budgetGuard,freshInput } from "./validation-budget.ts";
test("missing, future and six-hour-old peer inputs are rejected",()=>{
  const now=Date.parse("2026-12-30T12:00:00Z");
  for (const stamp of [null,"bad","2026-12-30T12:01:00Z","2026-12-30T06:00:00Z"])
    expect(freshInput(stamp,now)).toBe(false);
  expect(freshInput("2026-12-30T06:00:01Z",now)).toBe(true);
});
test("after a denied claim the worker cannot spend more budget",async()=>{
  let claims=0;
  const reserve=budgetGuard(async()=>++claims<=1);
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
