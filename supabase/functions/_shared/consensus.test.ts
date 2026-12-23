import { test, expect } from "bun:test";
import { consensus } from "./consensus.ts";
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
