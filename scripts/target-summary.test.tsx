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
