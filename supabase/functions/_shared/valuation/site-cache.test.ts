import { test, expect } from "bun:test";
import { freshSiteResult, SITE_TTL } from "./site-cache.ts";
import { MODEL_VERSION, TARGET_REVISION } from "./config.ts";
const t=Date.parse("2026-12-01T13:00:00Z");
const stamp=new Date(t).toISOString();
const row={ticker:"MSFT",engine_version:MODEL_VERSION,target_revision:TARGET_REVISION,
  calculation_started_at:stamp,as_of:stamp,review:{required:false},price:{value:10},
  site_cache:{consensus:stamp,invalidated:null}};
test("a fast read requires a recent, matching snapshot",()=>{
  expect(freshSiteResult(row,"MSFT",t+SITE_TTL-1,stamp,null)).toBe(true);
  for(const now of [t-1,t+SITE_TTL]) expect(freshSiteResult(row,"MSFT",now,stamp,null)).toBe(false);
  for(const change of [{ticker:"AMD"},{target_revision:"old"},{engine_version:"old"},{review:undefined},
    {price:{value:0}},{site_cache:undefined},{calculation_started_at:"invalid"}])
    expect(freshSiteResult({...row,...change},"MSFT",t,stamp,null)).toBe(false);
});
test("news and changes in consensus invalidate even recent entries",()=>{
  expect(freshSiteResult(row,"MSFT",t,null,null)).toBe(false);
  expect(freshSiteResult(row,"MSFT",t,stamp,stamp)).toBe(false);
  const later=new Date(t+100).toISOString();
  expect(freshSiteResult({...row,as_of:later,site_cache:{consensus:stamp,invalidated:later}},"MSFT",t+200,stamp,later)).toBe(false);
});
