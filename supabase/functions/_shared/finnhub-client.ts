// Finnhub client shared by the valuation pipeline.
// The free plan allows ~60 calls a minute (and 30 a second). One valuation makes
// 5 core calls plus up to 26 peer stock/metric calls, and consecutive valuations
// re-fetch the same peers (AAPL, MSFT, GOOGL... are each other's curated peers),
// so a short panel run or a few page views used to exhaust the budget and fail
// with "Market data is busy". This client:
//  - caches successful responses per isolate with a per-endpoint TTL,
//  - shares one in-flight request between concurrent callers of the same path,
//  - caps concurrent upstream requests,
//  - retries a 429 at most twice after the server's Retry-After (capped), never a timeout.
// Timeouts (DataTimeoutError from the bounded transport) propagate unchanged.

export type FinnhubResult = { forbidden: true; data: null } | { forbidden: false; data: any };

export class FinnhubRateLimitError extends Error {
  constructor() { super("Finnhub 429"); this.name = "FinnhubRateLimitError"; }
}

// TTL by endpoint prefix, in ms. Quotes and news stay fresh; fundamentals change at most daily.
export const FINNHUB_TTL_MS: Record<string, number> = {
  "quote": 15_000,
  "company-news": 60_000,
  "stock/metric": 6 * 3600_000,
  "stock/peers": 24 * 3600_000,
  "stock/recommendation": 6 * 3600_000,
  "stock/price-target": 6 * 3600_000,
  "stock/profile2": 24 * 3600_000,
};
export const ttlFor = (path: string) => FINNHUB_TTL_MS[path.split("?")[0]] ?? 60_000;

export type FinnhubClientOptions = {
  key: string;
  transport: typeof fetch;
  base?: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  maxConcurrent?: number;
  maxRetries?: number;
  maxRetryWaitMs?: number;
  maxEntries?: number;
};

export function createFinnhubClient(o: FinnhubClientOptions) {
  const base = o.base ?? "https://finnhub.io/api/v1";
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const maxConcurrent = o.maxConcurrent ?? 4;
  const maxRetries = o.maxRetries ?? 2;
  const maxRetryWaitMs = o.maxRetryWaitMs ?? 4_000;
  const maxEntries = o.maxEntries ?? 2_000;
  const cache = new Map<string, { at: number; value: FinnhubResult }>();
  const inflight = new Map<string, Promise<FinnhubResult>>();
  let active = 0;
  const waiters: (() => void)[] = [];
  const stats = { upstream: 0, cacheHits: 0, shared: 0, retries: 0 };

  const acquire = async () => {
    if (active >= maxConcurrent) await new Promise<void>(r => waiters.push(r));
    active++;
  };
  const release = () => { active--; waiters.shift()?.(); };

  const retryWait = (r: Response, attempt: number) => {
    const header = Number(r.headers.get("retry-after"));
    const ms = Number.isFinite(header) && header > 0 ? header * 1000 : 1000 * 2 ** attempt;
    return Math.min(ms, maxRetryWaitMs);
  };

  const upstream = async (path: string): Promise<FinnhubResult> => {
    for (let attempt = 0; ; attempt++) {
      await acquire();
      let r: Response;
      try {
        stats.upstream++;
        r = await o.transport(`${base}/${path}${path.includes("?") ? "&" : "?"}token=${o.key}`);
      } finally { release(); }
      if (r.status === 403 || r.status === 401) { await r.body?.cancel(); return { forbidden: true, data: null }; }
      if (r.status === 429) {
        await r.body?.cancel();
        if (attempt >= maxRetries) throw new FinnhubRateLimitError();
        stats.retries++;
        await sleep(retryWait(r, attempt));
        continue;
      }
      if (!r.ok) { await r.body?.cancel(); throw new Error(`Finnhub ${r.status}`); }
      return { forbidden: false, data: await r.json() };
    }
  };

  const get = (path: string): Promise<FinnhubResult> => {
    const hit = cache.get(path);
    if (hit && now() - hit.at < ttlFor(path)) { stats.cacheHits++; return Promise.resolve(hit.value); }
    const pending = inflight.get(path);
    if (pending) { stats.shared++; return pending; }
    const p = upstream(path).then(value => {
      // Forbidden (plan) answers are cached too: they will not change within the TTL.
      if (cache.size >= maxEntries) cache.delete(cache.keys().next().value!);
      cache.set(path, { at: now(), value });
      return value;
    }).finally(() => inflight.delete(path));
    inflight.set(path, p);
    return p;
  };

  return { get, stats, clear: () => cache.clear() };
}
