// Relative valuation helpers (pure): growth/quality-adjusted peer multiples and own-history multiples.
import { RELATIVE } from "./config.ts";
import { isNum, quantile } from "./stats.ts";

export interface FitResult { intercept: number; growth_coef: number; margin_coef: number; r2: number; n: number }

/** OLS of y on [growth, margin] with intercept; null when the system is singular or n < 4. */
export function fitGrowthMargin(rows: { y: number; growth: number; margin: number }[]): FitResult | null {
  const n = rows.length;
  if (n < 4) return null;
  // Normal equations X'X b = X'y for X = [1, g, m].
  const X = rows.map(r => [1, r.growth, r.margin]);
  const A = [0, 1, 2].map(i => [0, 1, 2].map(j => X.reduce((s, x) => s + x[i] * x[j], 0)));
  const b = [0, 1, 2].map(i => X.reduce((s, x, k) => s + x[i] * rows[k].y, 0));
  const coef = solve3(A, b);
  if (!coef) return null;
  const meanY = rows.reduce((s, r) => s + r.y, 0) / n;
  const ssTot = rows.reduce((s, r) => s + (r.y - meanY) ** 2, 0);
  const ssRes = rows.reduce((s, r, k) => s + (r.y - (coef[0] + coef[1] * X[k][1] + coef[2] * X[k][2])) ** 2, 0);
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  return { intercept: coef[0], growth_coef: coef[1], margin_coef: coef[2], r2, n };
}
function solve3(A: number[][], b: number[]): number[] | null {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((row, i) => row[3] / M[i][i]);
}

export interface AdjustedMultiple {
  basis: "regression" | "median"; multiple: number; p25: number; p75: number; median: number;
  fit: FitResult | null; reason: string; predicted_unclamped?: number | null;
}
/**
 * Growth/quality adjustment: regress peer multiples (already outlier-screened) on revenue growth and EBIT margin,
 * then price the company at its own growth and margin. Falls back to the plain median when fewer than
 * RELATIVE.min_regression_peers peers have both inputs or R² < RELATIVE.min_r2. The prediction is clamped to the
 * peer range (no extrapolation); bear/bull scale it by the peer p25/median and p75/median ratios.
 */
export function adjustMultiple(peers: { multiple: number; growth: number | null; margin: number | null }[], target: { growth: number | null; margin: number | null },
  stats: { median: number | null; p25: number | null; p75: number | null }): AdjustedMultiple | null {
  if (!isNum(stats.median) || !isNum(stats.p25) || !isNum(stats.p75)) return null;
  const plain = (reason: string, fit: FitResult | null = null): AdjustedMultiple => ({ basis: "median", multiple: stats.median!, p25: stats.p25!, p75: stats.p75!, median: stats.median!, fit, reason });
  const rows = peers.filter(p => isNum(p.growth) && isNum(p.margin)).map(p => ({ y: p.multiple, growth: p.growth as number, margin: p.margin as number }));
  if (!isNum(target.growth) || !isNum(target.margin)) return plain("Plain peer median: company growth or EBIT margin unavailable.");
  if (rows.length < RELATIVE.min_regression_peers) return plain(`Plain peer median: ${rows.length} peers with growth and margin (regression needs ${RELATIVE.min_regression_peers}).`);
  const fit = fitGrowthMargin(rows);
  if (!fit) return plain("Plain peer median: regression could not be solved.");
  if (fit.r2 < RELATIVE.min_r2) return plain(`Plain peer median: regression fit is weak (R² ${fit.r2.toFixed(2)} < ${RELATIVE.min_r2}).`, fit);
  const raw = fit.intercept + fit.growth_coef * target.growth + fit.margin_coef * target.margin;
  const lo = Math.min(...rows.map(r => r.y)), hi = Math.max(...rows.map(r => r.y));
  const m = Math.min(hi, Math.max(lo, raw));
  return { basis: "regression", multiple: m, p25: m * stats.p25! / stats.median!, p75: m * stats.p75! / stats.median!, median: stats.median!, fit, predicted_unclamped: raw,
    reason: `Growth/margin regression across ${fit.n} peers (R² ${fit.r2.toFixed(2)})${m !== raw ? `; prediction ${raw.toFixed(1)}× clamped to the peer range ${lo.toFixed(1)}–${hi.toFixed(1)}×` : ""}.` };
}

export type SeriesPoint = { period: string; v: number };
export interface HistoryStats { values: SeriesPoint[]; median: number | null; p25: number | null; p75: number | null; years: number; reason: string | null }
/** Own-history multiple: last `years` fiscal-year values (newest first by period), positive and plausible; needs ≥ RELATIVE.min_history_years. */
export function historyStats(series: SeriesPoint[] | null | undefined, years: number, range?: readonly [number, number]): HistoryStats {
  const sorted = [...(series ?? [])].filter(p => typeof p?.period === "string").sort((a, b) => b.period.localeCompare(a.period)).slice(0, years);
  const values = sorted.filter(p => isNum(p.v) && p.v > 0 && (!range || (p.v >= range[0] && p.v <= range[1])));
  if (values.length < RELATIVE.min_history_years) return { values, median: null, p25: null, p75: null, years, reason: `Only ${values.length} usable fiscal-year multiples in the last ${years} years (need ${RELATIVE.min_history_years}).` };
  const v = values.map(p => p.v);
  return { values, median: quantile(v, 0.5), p25: quantile(v, 0.25), p75: quantile(v, 0.75), years, reason: null };
}
/** Median of a peer's own annual multiples (cyclicals: through-cycle peer multiple). */
export function seriesMedian(series: SeriesPoint[] | null | undefined, years: number, range?: readonly [number, number]) {
  return historyStats(series, years, range).median;
}
