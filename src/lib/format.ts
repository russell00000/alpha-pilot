/** Shared number formatting for financial outputs. Pure; null/NaN render as an em dash. */
const DASH = "—";
const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
const UNIT: Record<"raw" | "k" | "m" | "b", { div: number; suffix: string }> = {
  raw: { div: 1, suffix: "" },
  k: { div: 1e3, suffix: "k" },
  m: { div: 1e6, suffix: "m" },
  b: { div: 1e9, suffix: "bn" },
};

/** fmtMoney(-1234567000) → "($1,234.6m)". Thousands separators; negatives in parentheses. */
export function fmtMoney(value: number | null | undefined, unit: "raw" | "k" | "m" | "b" = "m", decimals = 1): string {
  if (!ok(value)) return DASH;
  const { div, suffix } = UNIT[unit];
  const body = (Math.abs(value) / div).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const s = `$${body}${suffix}`;
  return value < 0 ? `(${s})` : s;
}

/** fmtPct(0.0937) → "9.4%". Input is a ratio. */
export function fmtPct(value: number | null | undefined, decimals = 1): string {
  if (!ok(value)) return DASH;
  return `${(value * 100).toFixed(decimals)}%`;
}

/** fmtMultiple(8.123) → "8.1x". */
export function fmtMultiple(value: number | null | undefined, decimals = 1): string {
  if (!ok(value)) return DASH;
  return `${value.toFixed(decimals)}x`;
}

/** fmtPerShare(21.639) → "$21.64"; negatives in parentheses. */
export function fmtPerShare(value: number | null | undefined): string {
  if (!ok(value)) return DASH;
  const s = `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return value < 0 ? `(${s})` : s;
}
