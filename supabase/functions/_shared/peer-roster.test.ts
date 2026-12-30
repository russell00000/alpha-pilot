import {test,expect} from "bun:test";
import {reusableRoster} from "./peer-roster.ts";
test("reuse only comparable, current and complete peer rosters",()=>{
  const now=Date.parse("2026-12-30T12:00:00Z");
  const value={company:["BRK-B","A","B","C"],industry:[],sector:[],sic:3571,sectorScreen:false};
  const ok=(v:unknown=value,hours=22,news=false)=>reusableRoster(v,new Date(now-hours*3600000).toISOString(),now,3571,false,news);
  expect(ok()).toBe(true);
  expect(ok(value,72)).toBe(false);
  expect(ok(value,-1)).toBe(false);
  expect(ok(value,1,true)).toBe(false);
  expect(ok({...value,sectorScreen:true})).toBe(false);
  expect(ok({...value,sic:1234})).toBe(false);
  expect(ok({...value,industry:null})).toBe(false);
  expect(ok({...value,company:["A"]})).toBe(false);
  expect(ok({...value,company:["A","B","C","D?x=1"]})).toBe(false);
});
