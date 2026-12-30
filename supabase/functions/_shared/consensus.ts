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
