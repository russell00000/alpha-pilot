import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import TargetSummary from "../src/components/valuation/TargetSummary";
import type { ValuationResult } from "../src/lib/valuation";

function render(patch: Partial<ValuationResult>) {
  const v = {
    peer_target_12m: 100, price: { value: 100 }, analyst_score: 4,
    analyst: { targets: { mean: 120 }, recommendation: { total: 6, period: "2026-12-01" } },
    ...patch,
  } as ValuationResult;
  return renderToStaticMarkup(<TargetSummary v={v} />);
}
test("show both inputs and the exact server target alongside sentiment", () => {
  const html = render({ balanced_12m: { target:108, analyst_weight:0.4, upside:0.08, reason:null } });
  for (const text of ["$108.00","$100.00","$120.00","60%","40%","4.00","6","Finnhub"]) expect(html).toContain(text);
});
test("peer-only and legacy responses do not imply a blend", () => {
  const html = render({ balanced_12m:{target:100,analyst_weight:0,upside:0,reason:"No range"} });
  expect(html).toContain("Peer model only");
  expect(html).toContain("No range");
  expect(render({peer_target_12m:null})).not.toContain("Balanced target");
  expect(render({analyst_score:null})).not.toContain("Analyst sentiment");
});

import { FootballField, ScenarioCards, ScenarioCone } from "../src/components/valuation/ScenarioViews";
test("partial scenario payloads cannot crash a usable target page",()=>{
  for(const scenarios of [{},{base:{value:200}},undefined]){
    const v={scenarios,price:{value:180}} as unknown as ValuationResult;
    expect(renderToStaticMarkup(<ScenarioCards v={v}/>)).toBe("");
    expect(renderToStaticMarkup(<ScenarioCone v={v}/>)).toBe("");
  }
});
test("no chart range is inferred from missing method scenarios",()=>{
  const v={methods:[{status:"used",value_per_share:200}],analyst:{targets:null}} as unknown as ValuationResult;
  expect(renderToStaticMarkup(<FootballField v={v} week52={null}/>)).toBe("");
});

import ValueComparison from "../src/components/valuation/ValueComparison";
test("present fair value stays distinct from the dated 12-month target",()=>{
  const v={as_of:"2027-01-02T15:00:00Z",price:{value:100},fair_value:95,upside:-0.05,
    peer_target_12m:120,balanced_12m:{target:126,analyst_weight:0.4}} as ValuationResult;
  const page=renderToStaticMarkup(<ValueComparison v={v}/>);
  for(const label of ["Jan 2027","Jan 2028","$95.00","$126.00","$100.00","analyst estimates"])
    expect(page).toContain(label);
  const blocked=renderToStaticMarkup(<ValueComparison v={{...v,peer_target_12m:null}}/>);
  expect(blocked).not.toContain("$126.00");
  expect(blocked).toContain("Unavailable");
  const peer=renderToStaticMarkup(<ValueComparison v={{...v,balanced_12m:null}}/>);
  expect(peer).toContain("$120.00");
  expect(peer).not.toContain("analyst estimates");
});
