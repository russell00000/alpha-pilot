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
