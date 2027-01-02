const instruments = {
  warrant: "Warrant", right: "Right", unit: "Unit", acquisition_unit: "Acquisition unit",
  partnership_unit: "Partnership unit", trust_unit: "Trust unit", equity_unit: "Equity unit",
} as const;
export function instrumentLabel(value?: string | null) {
  return value && Object.prototype.hasOwnProperty.call(instruments,value)
    ? instruments[value as keyof typeof instruments] : null;
}
export type AssetKind = keyof typeof instruments | "stock" | "crypto" | "etf" | "mutual_fund";

// Use the active listing first. Never infer an operating company from a
// missing quote, or let an equity fallback overrule a known fund.
export function securityType(symbol: string, listing?: string | null, quote?: AssetKind): AssetKind | null {
  if (instrumentLabel(listing)) return listing as AssetKind;
  if (listing === "etf" || listing === "stock" || listing === "mutual_fund" || listing === "crypto") return listing;
  if (symbol === "SPY" || symbol === "QQQ") return "etf";
  return quote ?? null;
}
