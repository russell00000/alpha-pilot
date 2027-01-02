import {expect,test} from "bun:test";
import {checkEstimateRoom,recentSubject,stripComparison} from "./forecast-reuse.ts";
import {BudgetWait} from "./validation-budget.ts";
import {loadEstimates} from "./estimates.ts";
const now=Date.parse("2027-01-02T15:00:00Z");
const at=(age:number)=>new Date(now-age).toISOString();
const stamp=at(600000);
const value={mean:135,low:112,high:150,analysts:10};
const forecast={ticker:"AAA",price:100,quoteSeconds:Date.parse(stamp)/1000,
  revenue:200,ebitda:40,marketCap:1000,ev:1200,fcf:20,fy0:"2027-09-30",fy1:"2028-09-30",
  eps0:5,eps1:6,sales0:235,sales1:251,comparison:{ticker:"AAA",value}};
const row={forecast,forecast_at:stamp};
test("recent issuer data stays tied to its original timestamp and ticker",()=>{
  const v=recentSubject(row,"AAA",100.1,now,null,false);
  expect(v?.stamp).toBe(stamp);
  expect(v?.benchmark).toEqual(value);
  expect(v?.forecast).toEqual(stripComparison(forecast));
  expect(v?.forecast).not.toHaveProperty("comparison");
  expect(recentSubject(row,"BBB",100,now,null,false)).toBeNull();
  expect(recentSubject(row,"AAA",100,now,null,true)).toBeNull();
  expect(recentSubject(row,"AAA",100,now,stamp,false)).toBeNull();
  for(const price of [0,NaN,101,99])expect(recentSubject(row,"AAA",price,now,null,false)).toBeNull();
});
test("reject stale forecasts, unverified comparisons, bad ranges and newer news",()=>{
  for(const patch of [
    {invalidated_at:at(1000)}, {forecast_at:at(3600000)}, {forecast_at:at(-1)},
    {forecast:{...forecast,quoteSeconds:now/1000+1}},
    {forecast:{...forecast,comparison:undefined}},
    {forecast:{...forecast,comparison:{ticker:"BBB",value}}},
    {forecast:{...forecast,comparison:{ticker:"AAA",value:{...value,high:100}}}},
    {forecast:{...forecast,sales0:null,eps0:null}},
  ]) expect(recentSubject({...row,...patch},"AAA",100,now,null,false)).toBeNull();
});
test("empty panels skip session setup and capacity includes both setup calls",async()=>{
  let claims=0;
  expect(await loadEstimates([],async()=>{claims++})).toEqual([]);
  expect(claims).toBe(0);
  expect(()=>checkEstimateRoom(24,4,2)).not.toThrow();
  expect(()=>checkEstimateRoom(25,4,2)).toThrow(BudgetWait);
  expect(()=>checkEstimateRoom(25,4,0)).not.toThrow();
  expect(()=>checkEstimateRoom(null,1,0)).toThrow(BudgetWait);
});
