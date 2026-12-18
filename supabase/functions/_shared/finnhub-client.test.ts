import { describe, expect, test } from "bun:test";
import { createFinnhubClient, FinnhubRateLimitError, ttlFor } from "./finnhub-client.ts";
import { DataTimeoutError } from "./bounded-fetch.ts";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

function harness(responses: (() => Response | Promise<Response>)[], opts: { maxConcurrent?: number } = {}) {
  let t = 0;
  const calls: string[] = [];
  const sleeps: number[] = [];
  const transport = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    const next = responses.shift();
    if (!next) throw new Error("unexpected call");
    return next();
  }) as typeof fetch;
  const client = createFinnhubClient({ key: "k", transport, now: () => t, sleep: async ms => { sleeps.push(ms); }, ...opts });
  return { client, calls, sleeps, advance: (ms: number) => { t += ms; } };
}

describe("finnhub client", () => {
  test("caches by path within the endpoint TTL and refetches after it", async () => {
    const h = harness([() => json({ metric: { pe: 1 } }), () => json({ metric: { pe: 2 } })]);
    expect((await h.client.get("stock/metric?symbol=AAPL&metric=all")).data.metric.pe).toBe(1);
    h.advance(ttlFor("stock/metric") - 1);
    expect((await h.client.get("stock/metric?symbol=AAPL&metric=all")).data.metric.pe).toBe(1);
    expect(h.calls.length).toBe(1);
    h.advance(2);
    expect((await h.client.get("stock/metric?symbol=AAPL&metric=all")).data.metric.pe).toBe(2);
    expect(h.calls.length).toBe(2);
    expect(h.calls[0]).toBe("https://finnhub.io/api/v1/stock/metric?symbol=AAPL&metric=all&token=k");
  });

  test("quotes expire quickly", () => {
    expect(ttlFor("quote?symbol=AAPL")).toBe(15_000);
    expect(ttlFor("stock/peers?symbol=AAPL&grouping=industry")).toBe(24 * 3600_000);
  });

  test("concurrent callers share one upstream request", async () => {
    const h = harness([() => json({ c: 1 })]);
    const [a, b] = await Promise.all([h.client.get("quote?symbol=MSFT"), h.client.get("quote?symbol=MSFT")]);
    expect(a.data.c).toBe(1);
    expect(b.data.c).toBe(1);
    expect(h.calls.length).toBe(1);
  });

  test("retries a 429 after Retry-After (capped) and succeeds", async () => {
    const h = harness([() => json({}, 429, { "retry-after": "30" }), () => json({ ok: 1 })]);
    expect((await h.client.get("stock/metric?symbol=NVDA&metric=all")).data.ok).toBe(1);
    expect(h.sleeps).toEqual([4_000]);
  });

  test("gives up after two retries with a rate-limit error and caches nothing", async () => {
    const h = harness([() => json({}, 429), () => json({}, 429), () => json({}, 429), () => json({ ok: 1 })]);
    await expect(h.client.get("quote?symbol=AAPL")).rejects.toBeInstanceOf(FinnhubRateLimitError);
    expect(h.sleeps).toEqual([1000, 2000]);
    expect((await h.client.get("quote?symbol=AAPL")).data.ok).toBe(1);
  });

  test("never retries a timeout", async () => {
    const h = harness([() => { throw new DataTimeoutError(); }]);
    await expect(h.client.get("quote?symbol=AAPL")).rejects.toBeInstanceOf(DataTimeoutError);
    expect(h.calls.length).toBe(1);
  });

  test("plan-forbidden answers return forbidden and other errors throw", async () => {
    const h = harness([() => json({}, 403), () => json({}, 500)]);
    expect(await h.client.get("stock/price-target?symbol=AAPL")).toEqual({ forbidden: true, data: null });
    await expect(h.client.get("stock/recommendation?symbol=AAPL")).rejects.toThrow("Finnhub 500");
  });

  test("caps concurrent upstream requests", async () => {
    let live = 0, peak = 0;
    const slow = () => new Promise<Response>(r => { live++; peak = Math.max(peak, live); setTimeout(() => { live--; r(json({})); }, 5); });
    const h = harness(Array.from({ length: 10 }, () => slow), { maxConcurrent: 3 });
    await Promise.all(Array.from({ length: 10 }, (_, i) => h.client.get(`stock/metric?symbol=T${i}&metric=all`)));
    expect(peak).toBe(3);
  });
});
