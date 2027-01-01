import { expect, test } from "bun:test";
import { backtest } from "./industry-backtest.ts";
import { industryWeight } from "../supabase/functions/_shared/valuation/balance.ts";
import { outcomeWindow } from "../supabase/functions/_shared/valuation/outcome.ts";

const rows = [2019,2020,2021,2022,2023,2024,2025].flatMap(year=>Array.from({length:20},(_,i)=>({
  ticker:"T"+i, cik:String(i+1).padStart(10,"0"), sic:7372, origin:year+"-03-01", revision:"test",
  tier:"standard",status:"paired",spot:100,peer:110,analyst:130,published_target:118,analyst_weight:0.4,
  close_date:(year+1)+"-03-01",actual:124,settled_at:(year+1)+"-03-02T15:00:00Z",
})));
const run=(data:typeof rows)=>backtest(data,"2026-06-30","test").industries[0];
test("select on past years, skip embargo, reject a reversal in untouched years",()=>{
  const result=run(rows);
  const report=backtest(rows,"2026-06-30","test");
  expect(report.start).toBe("2021-07-01");
  expect(report.excluded.before_five_year_window).toBe(60);
  expect(result.cohorts.map(c=>c.from)).toEqual(["2021-07-01","2022-07-01","2024-07-01"]);
  expect(result.decision).toBe("candidate_for_review");
  expect(result.trainingWinner).toBe(0.7);
  expect(result.scores?.length).toBe(11);
  expect(run(rows.map(r=>r.origin.startsWith("2024")?{...r,actual:110}:r))).toEqual(result);
  const reverse=run(rows.map(r=>r.origin>="2025"?{...r,actual:110}:r));
  expect(reverse.trainingWinner).toBe(0.7);
  expect(reverse.decision).toBe("keep_default");
});
test("do not combine industries, borrow future outcomes or count duplicate months",()=>{
  expect(run(rows.map(r=>r.ticker==="T1"?{...r,sic:3674}:r)).decision).toBe("insufficient_history");
  expect(run(rows.map(r=>({...r,settled_at:"2025-06-01"}))).decision).toBe("insufficient_history");
  expect(run(rows.map(r=>({...r,close_date:r.origin}))).decision).toBe("insufficient_history");
  expect(()=>run([...rows,rows[rows.length-1]])).toThrow("Duplicate");
  expect(backtest(rows,"2019-06-01","test").excluded.not_due).toBe(20);
  expect(backtest(rows,"2026-06-30","different").industries).toHaveLength(0);
});
test("cautious or missing forecasts cannot drive standard weights",()=>{
  expect(run(rows.map(r=>({...r,tier:"cautious"}))).decision).toBe("insufficient_history");
  expect(run(rows.map(r=>({...r,status:"held"}))).decision).toBe("insufficient_history");
});
test("approved industry rules only apply to matching issuers inside their effective window",()=>{
  const rules={7372:{analyst:0.6,effective:"2027-01-01",expires:"2028-01-01"}};
  expect(industryWeight(7372,"2027-02-01",rules)).toBe(0.6);
  expect(industryWeight(3674,"2027-02-01",rules)).toBe(0.4);
  expect(industryWeight(7372,"2026-12-31",rules)).toBe(0.4);
  expect(industryWeight(7372,"2028-01-01",rules)).toBe(0.4);
});
test("chart omits today's unfinished session and rejects wrong listings, currencies and splits",()=>{
  const now=Date.parse("2026-12-31T15:00:00Z");
  const chart={meta:{symbol:"BRK.B",currency:"USD",exchangeTimezoneName:"America/New_York"},
    timestamp:[now/1000-86400,now/1000],indicators:{quote:[{close:[100,120]}]}};
  expect(outcomeWindow(chart,"BRK-B",now)?.sessions).toEqual([{date:"2026-12-30",close:100}]);
  expect(outcomeWindow(chart,"BRK-A",now)).toBeNull();
  expect(outcomeWindow({...chart,meta:{...chart.meta,currency:"EUR"}},"BRK-B",now)).toBeNull();
  expect(outcomeWindow({...chart,events:{splits:{one:{date:now/1000,numerator:1,denominator:0}}}},"BRK-B",now)).toBeNull();
});
