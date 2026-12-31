// Relative valuation helpers (pure): growth/quality-adjusted peer multiples and own-history multiples.
import { QUALITY, RELATIVE } from "./config.ts";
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
/**
 * Smallest R² at `n` peers that is still distinguishable from noise at level `alpha`.
 *
 * The fit has k = 2 predictors plus an intercept, so under the null (peer multiples unrelated to
 * growth and margin) R² ~ Beta(k/2, (n−k−1)/2). For k = 2 that Beta has a closed-form tail:
 *
 *     P(R² ≥ r) = (1 − r)^((n−3)/2)
 *
 * which inverts to the threshold below. This is exactly the F(2, n−3) test written in closed form,
 * so no critical-value table is needed.
 *
 * Why this matters: a single fixed threshold is only ever calibrated for one peer count. 0.30 is
 * the right 5% bar at n ≈ 20. At the 6-peer floor the honest equivalent is 0.86 — noise alone
 * averages R² = 2/(n−1) = 0.40 there, and 58% of it cleared a 0.30 bar in simulation.
 *
 * Returns 1 when n ≤ 3, where there are no residual degrees of freedom and nothing is testable.
 */
export function minR2ForPeers(n: number, alpha: number = RELATIVE.regression_alpha): number {
  const d = n - 3; // residual degrees of freedom
  if (!Number.isFinite(n) || d <= 0) return 1;
  return 1 - Math.pow(alpha, 2 / d);
}

/**
 * The R² a fit must clear at `n` peers: significant at RELATIVE.regression_alpha AND explaining at
 * least RELATIVE.min_r2 of the spread. Significance binds below ~20 peers, the floor above it, so
 * behaviour at the peer counts where 0.30 was already defensible is unchanged.
 */
export function regressionGate(n: number): number {
  return Math.max(RELATIVE.min_r2, minR2ForPeers(n));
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
  basis: "regression" | "quality" | "median"; multiple: number; p25: number; p75: number; median: number;
  fit: FitResult | null; reason: string; predicted_unclamped?: number | null; quality?: QualityAdjusted;
}
/**
 * Growth/quality adjustment: regress peer multiples (already outlier-screened) on revenue growth and EBIT margin,
 * then price the company at its own growth and margin. Falls back to the plain median when fewer than
 * RELATIVE.min_regression_peers peers have both inputs or R² is below regressionGate(n) (significance at
 * RELATIVE.regression_alpha, floored at RELATIVE.min_r2). The prediction is clamped to the
 * peer range (no extrapolation); bear/bull scale it by the peer p25/median and p75/median ratios.
 */
/** Per-peer quality factor (see QUALITY in config.ts); null when either side lacks growth or a usable margin. */
export function qualityFactor(key: string, target: { growth: number | null; margin: number | null }, peer: { growth: number | null; margin: number | null }): number | null {
  if (!isNum(target.growth) || !isNum(peer.growth)) return null;
  const [glo, ghi] = QUALITY.growth_clamp;
  const g = (x: number) => Math.min(ghi, Math.max(glo, x));
  let f = Math.pow((1 + g(target.growth)) / (1 + g(peer.growth)), QUALITY.growth_years * QUALITY.growth_shrink);
  const e = QUALITY.margin_exponent[key] ?? 0;
  if (e > 0) {
    if (!isNum(target.margin) || !isNum(peer.margin) || target.margin < QUALITY.min_margin || peer.margin < QUALITY.min_margin) return null;
    f *= Math.pow(target.margin / peer.margin, e);
  }
  const [lo, hi] = QUALITY.factor_clamp;
  return Math.min(hi, Math.max(lo, f));
}

export interface QualityAdjusted { multiple: number; p25: number; p75: number; n: number; factors: { multiple: number; factor: number; adjusted: number }[] }
/** Median (and quartiles) of peer multiples each scaled by the company's quality factor vs that peer. */
export function qualityAdjust(key: string, peers: { multiple: number; growth: number | null; margin: number | null }[], target: { growth: number | null; margin: number | null }): QualityAdjusted | null {
  const factors = peers.map(p => ({ p, f: qualityFactor(key, target, p) })).filter(x => x.f !== null).map(x => ({ multiple: x.p.multiple, factor: x.f as number, adjusted: x.p.multiple * (x.f as number) }));
  if (factors.length < QUALITY.min_peers) return null;
  const adj = factors.map(x => x.adjusted);
  const m = quantile(adj, 0.5), lo = quantile(adj, 0.25), hi = quantile(adj, 0.75);
  if (!isNum(m) || !isNum(lo) || !isNum(hi)) return null;
  return { multiple: m, p25: lo, p75: hi, n: factors.length, factors };
}

export function adjustMultiple(peers: { multiple: number; growth: number | null; margin: number | null }[], target: { growth: number | null; margin: number | null },
  stats: { median: number | null; p25: number | null; p75: number | null }, opts: { key?: string; quality?: boolean } = {}): AdjustedMultiple | null {
  if (!isNum(stats.median) || !isNum(stats.p25) || !isNum(stats.p75)) return null;
  const median = (reason: string, fit: FitResult | null = null): AdjustedMultiple => ({ basis: "median", multiple: stats.median!, p25: stats.p25!, p75: stats.p75!, median: stats.median!, fit, reason });
  // When the regression is not usable, price the company against each peer adjusted for growth and margin.
  const plain = (reason: string, fit: FitResult | null = null): AdjustedMultiple => {
    if (opts.quality && opts.key) {
      const q = qualityAdjust(opts.key, peers, target);
      if (q) return { basis: "quality", multiple: q.multiple, p25: q.p25, p75: q.p75, median: stats.median!, fit, quality: q,
        reason: `Quality-adjusted peers: each of ${q.n} peer multiples scaled for the company's revenue growth${(QUALITY.margin_exponent[opts.key] ?? 0) > 0 ? " and EBIT margin" : ""} versus that peer (median ${stats.median!.toFixed(1)}× → ${q.multiple.toFixed(1)}×). ${reason.replace(/^Plain peer median: /, "Regression not used: ")}` };
    }
    return median(reason, fit);
  };
  const rows = peers.filter(p => isNum(p.growth) && isNum(p.margin)).map(p => ({ y: p.multiple, growth: p.growth as number, margin: p.margin as number }));
  if (!isNum(target.growth) || !isNum(target.margin)) return median("Plain peer median: company growth or EBIT margin unavailable.");
  if (rows.length < RELATIVE.min_regression_peers) return plain(`Plain peer median: ${rows.length} peers with growth and margin (regression needs ${RELATIVE.min_regression_peers}).`);
  const fit = fitGrowthMargin(rows);
  if (!fit) return plain("Plain peer median: regression could not be solved.");
  const needed = regressionGate(fit.n);
  if (fit.r2 < needed) return plain(`Plain peer median: regression fit is weak (R² ${fit.r2.toFixed(2)} < ${needed.toFixed(2)} needed at ${fit.n} peers).`, fit);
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
