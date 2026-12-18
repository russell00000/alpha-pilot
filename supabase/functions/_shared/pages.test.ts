import { test, expect } from "bun:test";
import { readShard } from "./pages.ts";
test("database shards span the row cap without gaps or duplicates", async () => {
  const source = Array.from({length: 4301}, (_, i) => i);
  const read = async (a:number,b:number) => ({data:source.slice(a,Math.min(b+1,a+1000)),error:null});
  expect(await readShard(1500, 2301, read)).toEqual(source.slice(1500,3801));
  expect(await readShard(4000, 1000, read)).toEqual(source.slice(4000));
});
test("failed pages cannot silently truncate a shard", async () => {
  await expect(readShard(0,2000,async (i)=>({data:Array(1000),error:i>0}))).rejects.toThrow();
});
