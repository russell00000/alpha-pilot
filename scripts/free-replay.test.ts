import { test, expect } from "bun:test";
import { replay } from "./free-replay.ts";

const forecasts=["MSFT","AAPL","GOOGL","META","AMZN","ORCL"].map(ticker=>({
  ticker,price:100,marketCap:null,ev:null,fcf:null,ebitda:null,revenue:null,
  fy0:"2024-12-31",fy1:"2025-12-31",eps0:5,eps1:5,sales0:500,sales1:500,
}));
const analyst={mean:120,low:100,high:135,count:10};
const outcome={actual:110,closeDate:"2025-03-12",analyst,shorter:analyst};
const panel=(actual:number)=>({"2024-03-12":{forecasts,outcomes:{MSFT:{...outcome,actual},TSLA:outcome}}});
test("changing only realized prices cannot change forecasts",()=>{
  const a=replay(panel(110)), b=replay(panel(250));
  expect(a.skipped.length).toBe(1);
  expect(a.rows[0].peer).toBeCloseTo(100);
  expect(a.rows[0].policy).toBeCloseTo(108);
  expect(b.rows[0].peer).toBe(a.rows[0].peer);
  expect(b.rows[0].policy).toBe(a.rows[0].policy);
  expect(a.scores.find(r=>r.analystWeight===0.5)!.errorPoints).toBeCloseTo(0);
  expect(a.scores.find(r=>r.analystWeight==="policy")!.errorPoints).toBeCloseTo(2);
});
test("reject outcomes before the anniversary and reject missing peer coverage",()=>{
  const p=panel(110);
  p["2024-03-12"].outcomes.MSFT.closeDate="2025-03-11";
  expect(()=>replay(p)).toThrow("Misaligned");
  expect(()=>replay({"2024-03-12":{forecasts:forecasts.slice(0,4),outcomes:{MSFT:outcome}}})).toThrow("No matched");
});
