export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export function mean(values: number[]) { return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null; }
/** Sample standard deviation (n − 1). */
export function stdDev(values: number[]) {
  if (values.length < 2) return null;
  const m = mean(values) as number;
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}
/** Linear-interpolated quantile of an ascending-sorted copy. */
export function quantile(values: number[], q: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export const median = (values: number[]) => quantile(values, 0.5);
/** Annualized volatility of daily log returns. */
export function annualizedVolatility(closes: number[], periodsPerYear = 252) {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) if (closes[i] > 0 && closes[i - 1] > 0) r.push(Math.log(closes[i] / closes[i - 1]));
  const sd = stdDev(r);
  return sd === null ? null : sd * Math.sqrt(periodsPerYear);
}
