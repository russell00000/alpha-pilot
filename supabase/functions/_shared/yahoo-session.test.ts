import { expect, test } from "bun:test";
import { getYahooCrumb } from "./yahoo-session.ts";
import { BudgetWait } from "./validation-budget.ts";

test("session setup consumes two claims on misses and none on cache hits",async()=>{
  const original=globalThis.fetch;
  let calls=0,claims=0;
  try{
    globalThis.fetch=(async()=>{calls++;return new Response(null,{status:429})}) as typeof fetch;
    const claim=async()=>{claims++};
    await expect(getYahooCrumb(claim)).rejects.toThrow("429");
    expect(calls).toBe(1);
    globalThis.fetch=(async url=>{
      calls++;
      return String(url).includes("getcrumb") ? new Response("fixture") :
        new Response(null,{headers:{"set-cookie":"a=fixture"}});
    }) as typeof fetch;
    await expect(getYahooCrumb(async()=>{if(++claims===3)throw new BudgetWait()})).rejects.toBeInstanceOf(BudgetWait);
    expect(calls).toBe(2);
    expect((await getYahooCrumb(claim))?.crumb).toBe("fixture");
    expect((await getYahooCrumb(claim))?.crumb).toBe("fixture");
    expect([claims,calls]).toEqual([5,4]);
  }finally{globalThis.fetch=original}
});
