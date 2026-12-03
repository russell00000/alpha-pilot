// Range ids match the market-data function's historical ranges ("1W" = five trading days).
export const PRICE_RANGES = [
  { id: "1D", label: "1D" },
  { id: "1W", label: "5D" },
  { id: "1M", label: "1M" },
  { id: "6M", label: "6M" },
  { id: "1Y", label: "1Y" },
  { id: "5Y", label: "5Y" },
] as const;
