import { test, expect } from "bun:test";
import { consensus, listingTime } from "./consensus.ts";
const fd = { targetMeanPrice:{raw:120}, numberOfAnalystOpinions:{raw:8} };
test("consensus accepts positive USD targets and preserves unavailable limits",()=>{
  expect(consensus(fd,"USD",110)).toEqual({mean:120,analysts:8,low:null,high:null});
});
test("reject thin, reversed and non-USD data",()=>{
  expect(consensus(fd,"EUR",110)).toBeNull();
  expect(consensus({...fd,numberOfAnalystOpinions:{raw:2}},"USD",110)).toBeNull();
  expect(consensus({...fd,targetHighPrice:{raw:90}},"USD",110)).toBeNull();
  expect(consensus({...fd,targetMeanPrice:{raw:NaN}},"USD",110)).toBeNull();
});

import { matchedConsensus } from "./consensus.ts";
test("forecast benchmark checks listing, share class, currency and coverage",()=>{
  const quote={symbol:"BRK-B",currency:"USD"};
  expect(matchedConsensus("BRK.B",quote,fd,110)?.mean).toBe(120);
  expect(matchedConsensus("BRK.A",quote,fd,110)).toBeNull();
  expect(matchedConsensus("BRK.B",{...quote,currency:"EUR"},fd,110)).toBeNull();
  expect(matchedConsensus("BRK.B",quote,{...fd,numberOfAnalystOpinions:{raw:1}},110)).toBeNull();
  expect(matchedConsensus("BRK.B",quote,{...fd,targetLowPrice:{raw:160}},110)).toBeNull();
});

test("live estimates and comparisons require a recent quote for the same USD listing", () => {
  const now = Date.UTC(2026,11,23), raw = now / 1000 - 86400;
  const price = { symbol:"brk-b", currency:"USD", regularMarketTime:{ raw } };
  expect(listingTime("BRK.B", { price }, now)).toBe(raw);
  expect(listingTime("BRK.B", { price:{ ...price, regularMarketTime:raw } }, now)).toBe(raw);
  expect(listingTime("BRK.A", { price }, now)).toBeNull();
  expect(listingTime("BRK.B", { symbol:"BRK-A", price }, now)).toBeNull();
  for (const patch of [{symbol:undefined}, {currency:"EUR"}, {regularMarketTime:undefined},
    {regularMarketTime:now/1000+1}, {regularMarketTime:raw-7*86400}, {regularMarketTime:NaN}]) {
    expect(listingTime("BRK.B", { price:{ ...price, ...patch } }, now)).toBeNull();
  }
});
