export type AssetKind = "stock" | "crypto" | "etf" | "mutual_fund";

// Use the active listing first. Never infer an operating company from a
// missing quote, or let an equity fallback overrule a known fund.
export function securityType(symbol: string, listing?: string | null, quote?: AssetKind): AssetKind | null {
  if (listing === "etf" || listing === "stock" || listing === "mutual_fund" || listing === "crypto") return listing;
  if (symbol === "SPY" || symbol === "QQQ") return "etf";
  return quote ?? null;
}
