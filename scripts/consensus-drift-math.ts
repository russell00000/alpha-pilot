/** Pure statistics for consensus-drift, kept separate so they can be tested without network. */
export type Pair = { ticker: string; ours: number; consensus: number };
export type Drift = Pair & { gap: number };

/** Signed relative distance from consensus. +0.2 means we are 20% above the street. */
export function drift(p: Pair): Drift {
  return { ...p, gap: p.ours / p.consensus - 1 };
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  // Linear interpolation between order statistics, so a short sample is not rounded
  // to whichever single observation happens to sit nearest the index.
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function summarize(drifts: Drift[], tolerance: number) {
  const abs = drifts.map(d => Math.abs(d.gap)).sort((a, b) => a - b);
  // A gap exactly at the tolerance is inside it. Without the epsilon that rule is decided
  // by binary representation rather than by the rule: 135/100 - 1 is 0.35000000000000009,
  // so a stock sitting precisely on a 35% band would be reported as a breach.
  const outside = drifts.filter(d => Math.abs(d.gap) > tolerance + 1e-9).length;
  return {
    n: drifts.length,
    median: quantile(abs, 0.5),
    p90: quantile(abs, 0.9),
    outside,
    outsideShare: drifts.length ? outside / drifts.length : 0,
    worst: [...drifts].sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)).slice(0, 8),
  };
}
