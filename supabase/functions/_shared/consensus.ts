import { PROJECTED } from "./valuation/config.ts";

// Yahoo can return a different listing or a suspended security. Check the
// response before either the estimate cache or analyst comparison sees it.
export function listingTime(ticker: string, result: {
  symbol?: string;
  price?: { symbol?: string; currency?: string; regularMarketTime?: number | { raw?: number } };
}, now = Date.now()): number | null {
  const normalize = (s: string) => s.toUpperCase().replaceAll(".", "-");
  const matches = (s: unknown) => typeof s === "string" && normalize(s) === normalize(ticker);
  const quote = result?.price;
  if (!ticker || quote?.currency !== "USD" || !matches(quote.symbol) ||
      (result.symbol != null && !matches(result.symbol))) return null;
  const time = quote.regularMarketTime;
  const seconds = typeof time === "number" ? time : time?.raw;
  if (!seconds || !Number.isSafeInteger(seconds)) return null;
  const age = now - seconds * 1000;
  return age >= 0 && age <= PROJECTED.maxQuoteAgeDays * 86400000 ? seconds : null;
}

// Yahoo quoteSummary targets are quoted in the listing currency.
// Keep thin, malformed and invalid-range observations out of the comparison.
export function consensus(fd: Record<string,{ raw?: number } | undefined>, currency: string, price: number | null) {
  const mean = fd.targetMeanPrice?.raw, analysts = fd.numberOfAnalystOpinions?.raw;
  const low = fd.targetLowPrice?.raw ?? null, high = fd.targetHighPrice?.raw ?? null;
  if (currency !== "USD" || !mean || !Number.isFinite(mean) || mean <= 0 ||
      !analysts || !Number.isSafeInteger(analysts) || analysts < 3 ||
      !price || price <= 0 || !Number.isFinite(price) ||
      (low !== null && (!Number.isFinite(low) || low <= 0 || low > mean)) ||
      (high !== null && (!Number.isFinite(high) || high < mean))) return null;
  return { mean, analysts, low, high };
}

// Reuse the subject's own forecast response only. Never copy peer targets.
export function matchedConsensus(ticker:string, quote:{symbol?:string;currency?:string},
  fd: Parameters<typeof consensus>[0] | undefined, price:number|null) {
  if (!fd || typeof quote?.symbol!=="string" || quote.symbol.toUpperCase().replaceAll(".","-")!==ticker.toUpperCase().replaceAll(".","-")) return null;
  return consensus(fd,quote.currency??"",price);
}
