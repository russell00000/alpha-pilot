import { expect, test } from "bun:test";
import { materialSince } from "./events.ts";
const item = { datetime: 15, related: "AAA, BBB", headline: "Company cuts guidance" };
const check = (rows: unknown) => materialSince(rows, "BBB", 10000, 20000);
test("only fresh ticker-specific events trigger a refresh", () => {
  expect(check([null, {}, { ...item, datetime: 10 }, { ...item, datetime: 21 },
    { ...item, related: "BBBA" }, { ...item, headline: "Top picks" }])).toBeNull();
  expect(check([item, { ...item, datetime: 19 }, item])).toBe(19000);
  expect(materialSince([item], "BBB", 15000, 25000)).toBeNull();
});
test("malformed news and headlines without issuer metadata cannot move a valuation", () => {
  expect(check({error: "busy"})).toBeNull();
  expect(check([{...item, related: undefined}])).toBeNull();
});

import { materialSignals } from "./events.ts";
test("material events coalesce per issuer and ignore stale, future or untagged stories",()=>{
  const now=Date.parse("2026-12-30T12:00:00Z");
  const story={headline:"Quarterly earnings",related:"brk.b, AMD",datetime:now/1000};
  expect(materialSignals([story,story,{...story,datetime:story.datetime-1},
    {...story,related:"OLD",datetime:story.datetime-86400},
    {...story,related:"NEXT",datetime:story.datetime+1},
    {...story,related:"",headline:"NVDA earnings"},{...story,related:"BAD!",headline:"buyback"},
    {...story,related:"T",headline:"Interview"}],now)).toEqual(
    ["BRK-B","AMD"].map(symbol=>({symbol,event_at:new Date(now).toISOString()})));
});
