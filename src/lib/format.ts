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

/** fmtSignedPct(0.153) → "+15.3%"; fmtSignedPct(-0.02) → "−2.0%". Input is a ratio. */
export function fmtSignedPct(value: number | null | undefined, decimals = 1): string {
  if (!ok(value)) return DASH;
  const s = `${Math.abs(value * 100).toFixed(decimals)}%`;
  return value > 0 ? `+${s}` : value < 0 ? `−${s}` : s;
}

/** fmtCompactMoney(2.41e12) → "$2.41T"; picks T/B/M automatically; negatives in parentheses. */
export function fmtCompactMoney(value: number | null | undefined, decimals = 2): string {
  if (!ok(value)) return DASH;
  const a = Math.abs(value);
  const [div, suf] = a >= 1e12 ? [1e12, "T"] : a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : [1, ""];
  const s = `$${(a / div).toFixed(decimals)}${suf}`;
  return value < 0 ? `(${s})` : s;
}
