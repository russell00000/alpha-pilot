import { PROJECTED as C } from "./config.ts";
import { qualityFactor } from "./relative.ts";
import { quantile } from "./stats.ts";
import type { CompanyType } from "./config.ts";
import type { PeerMetrics, PeerMultipleKey, PeerStats } from "./engine.ts";

export interface Forecast {
  ticker: string;
  quoteSeconds?: number | null;
  marketCap: number | null;
  price: number;
  ev: number | null;
  revenue: number | null;
  ebitda: number | null;
  fcf: number | null;
  fy0: string;
  fy1: string;
  eps0: number | null;
  eps1: number | null;
  sales0: number | null;
  sales1: number | null;
}
export function calendarize(f: Forecast, asOf: string, useSalesForEps = true) {
  const now = Date.parse(asOf);
  const days = (Date.parse(f.fy0) - Math.floor(now / 86400000) * 86400000) / 86400000;
  // FY0 can remain in the provider feed between fiscal close and results.
  // Only bridge a short gap with a recent quote. Quote age cannot establish
  // when analysts last revised their estimates.
  const quoteAge = f.quoteSeconds == null ? NaN : (now - f.quoteSeconds * 1000) / 86400000;
  // Reject known stale or future prices before computing any peer multiple.
  // Missing timestamps still block rollover. Legacy panels without a timestamp
  // remain usable during the open fiscal year.
  if (days < 0 && f.quoteSeconds == null) return null;
  if (f.quoteSeconds != null && (!Number.isFinite(quoteAge) || quoteAge < 0 || quoteAge > C.maxQuoteAgeDays)) return null;
  const period = (Date.parse(f.fy1) - Date.parse(f.fy0)) / 86400000;
  if (
    !Number.isFinite(days + period) || period < C.minDays || period > C.maxDays || days < -C.rolloverDays || days > C.maxDays ||
    !(f.price > 0)
  ) return null;
  const fraction = Math.min(1, days / C.yearDays);
  function roll(a: number | null, b: number | null, salesRatio?: number) {
    if (
      !a || !b || a <= 0 || b <= 0 || !Number.isFinite(a + b) || b / a > C.maxAnnualRatio ||
      b / a < C.minAnnualRatio
    ) return null;
    // Calendarize the two reported fiscal estimates. Beyond FY1 fade the growth rate.
    // Beyond the last analyst year hold FY1 EPS per sales dollar
    // constant (flat share count). Do not repeat a margin change.
    const ratio = salesRatio ?? (b / a);
    const fy2 = b * ratio ** C.fade;
    if (days < 0) {
      // FY0 contributes no level after close. Use FY1 and the existing faded
      // FY2 projection, holding the level flat beyond FY2.
      const elapsed = -days / C.yearDays;
      return { now: b + elapsed * (fy2 - b), exit: fy2 };
    }
    return { now: fraction * a + (1 - fraction) * b, exit: fraction * b + (1 - fraction) * fy2 };
  }
  const sales = roll(f.sales0, f.sales1);
  const salesRatio = useSalesForEps && sales && f.sales0 && f.sales1 ? f.sales1 / f.sales0 : undefined;
  const eps = roll(f.eps0, f.eps1, salesRatio);
  function atMargin(metric: number | null) {
    if (!sales || !metric || !f.revenue || f.revenue <= 0) return null;
    const margin = metric / f.revenue;
    return margin >= C.minMargin && margin <= C.marginMax
      ? { now: margin * sales.now, exit: margin * sales.exit }
      : null;
  }
  return { ...f, epsBasis: !eps ? null : salesRatio ? "constant_fy1_margin" : "faded_eps_growth", rollover: days < 0, sales, eps, ebitdaForecast: atMargin(f.ebitda), cash: atMargin(f.fcf) };
}

export function profileFor(type: CompanyType, sic: number | null) {
  const inBand = (bands: readonly (readonly number[])[]) =>
    sic !== null && bands.some(([a, b]) => sic >= a && sic <= b);
  if (type === "cyclical" || type === "reit") return null;
  if (type === "financial") return "financial";
  if (type === "unprofitable_growth") return "loss";
  if (sic !== null && C.softwareSic.some((x) => x === sic)) return "software";
  if (inBand(C.stapleSic)) return "staples";
  if (sic !== 3571 && inBand(C.industrialSic)) return "industrial";
  return "growth";
}

type Args = {
  ticker: string;
  price: number;
  as_of: string;
  sic: number | null;
  diluted_shares: number | null;
  net_claims: number | null;
  forecasts?: Forecast[];
  peers: PeerMetrics[];
};
export function project(
  input: Args,
  type: CompanyType,
  stats: (p: PeerMetrics[], k: PeerMultipleKey, logScale: boolean) => PeerStats,
) {
  const profile = profileFor(type, input.sic);
  if (!profile || !input.forecasts?.length) return null;
  const rows = input.forecasts.flatMap((f) => calendarize(f, input.as_of, profile !== "financial") ?? []);
  const t = rows.find((x) => x.ticker === input.ticker);
  if (!t || Math.abs(t.price / input.price - 1) > C.maxQuoteGap) return null;
  const allowed = new Set(input.peers.map((p) => p.ticker));
  const peers = [
    ...new Map(rows.filter((r) => r.ticker !== t.ticker && allowed.has(r.ticker)).map((r) => [r.ticker, r]))
      .values(),
  ];
  const mult = peers.map((r) => ({
    ticker: r.ticker,
    market_cap: null,
    forward_pe: r.eps ? r.price / r.eps.now : null,
    ev_ebitda: r.ev && r.ebitdaForecast ? r.ev / r.ebitdaForecast.now : null,
    ev_sales: r.ev && r.sales ? r.ev / r.sales.now : null,
    p_fcf: r.marketCap && r.cash ? r.marketCap / r.cash.now : null,
  }));
  const w = C.weights[profile];
  let basisConflict = false;
  const attributes = (r: (typeof rows)[number]) => ({
    growth: r.sales ? r.sales.exit / r.sales.now - 1 : null,
    margin: r.ebitda && r.revenue && r.revenue > 0 ? r.ebitda / r.revenue : null,
    cash: r.fcf !== null && r.revenue && r.revenue > 0 ? r.fcf / r.revenue : null,
  });
  const company = attributes(t);
  const benchmarks = new Map(peers.map((p) => [p.ticker, attributes(p)]));
  const trialPeers = new Set<string>();
  const audit: Record<string, unknown> = {};
  const parts: {
    label: string;
    weight: number;
    base: number;
    bear: number;
    bull: number;
    unchanged: number;
    exit: number;
    median: number;
    applied: number;
    count: number;
    tickers: string[];
  }[] = [];
  const evBridge = input.net_claims, shares = input.diluted_shares;
  function add(label: string, key: PeerMultipleKey, metric: { now: number; exit: number } | null, weight: number) {
    if (!weight || !metric) return;
    const enterprise = key !== "forward_pe" && key !== "p_fcf";
    if (enterprise && (evBridge == null || !shares || shares <= 0)) return;
    const s = stats(mult, key, true);
    // Outliers still influence the fences. Missing or impossible values do not.
    for (const v of s.values) if (v.eligible ?? v.included) trialPeers.add(v.ticker);
    // Apply outlier fences before estimating differences in operating quality.
    const observations = s.values.map((v) => {
      const p = benchmarks.get(v.ticker)!;
      if (!v.included || profile === "financial") return { ...v, factor: 1, distance: 0 };
      const gaps = (["growth", "margin", "cash"] as const).map((k) => {
        const x = company[k], y = p[k];
        // For peer confidence only, charge an unknown gap the same penalty
        // as the maximum observed distance. This does not impute a margin
        // or change quality factors. Removing data cannot improve a match.
        return x === null || y === null ? 1 : Math.min(1, Math.abs(x - y));
      });
      const distance = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      // For capital-light issuers, EBITDA margin is not cash conversion.
      const factor = qualityFactor(key, company, p) ?? 1;
      return { ...v, factor, distance };
    });
    const kept = observations.filter((x) => x.included);
    audit[key] = {
      observations,
      missing: input.peers.filter((p) => !observations.some((x) => x.ticker === p.ticker)).map((p) => p.ticker),
    };
    if (s.median === null || s.p25 === null || s.p75 === null) return;
    const price = (m: number, x: number) => enterprise ? (m * x - evBridge!) / shares! : m * x;
    // In thin baskets preserve part of the issuer premium or discount, symmetrically.
    const own = (enterprise ? input.price * shares! + evBridge! : input.price) / metric.now;
    if (!Number.isFinite(own) || own <= 0) return;
    const distance = quantile(kept.map((x) => x.distance), 0.5) ?? 0;
    const reliability = 1 / Math.sqrt(1 + distance / C.matchScale);
    // Treat mismatch as a loss of effective observations. Previously the reliability
    // penalty reduced the final weight directly, and eight peers implied certainty.
    const effectiveCount = s.used.length * reliability;
    const peerWeight = Math.max(C.minPeerReliance, effectiveCount / (effectiveCount + C.priorCount));
    const normalized = kept.map((v) => v.multiple * v.factor);
    const percentile = (q: number) => quantile(normalized, q)!;
    Object.assign(audit[key] as object, { peerWeight, effectiveCount, normalizedMedian: percentile(0.5) });
    // An adjusted earnings forecast above implied EBITDA is a basis conflict, not
    // proof that either feed is incorrect. Reduce exposure to the flat margin proxy.
    if (key === "ev_ebitda" && w.earnings > 0 && t?.eps && shares && t.eps.exit * shares > metric.exit) {
      weight *= C.basisConflictWeight;
      basisConflict = true;
      Object.assign(audit[key] as object, { basisConflict: true });
    }
    // Preserve small relative changes. As the gap grows, limit the
    // log move to peerWeight times one doubling or halving.
    const adjust = (m: number) => own * Math.exp(peerWeight * Math.LN2 * Math.tanh(Math.log(m / own) / Math.LN2));
    const applied = adjust(percentile(0.5));
    Object.assign(audit[key] as object, { own, applied, logFences: true });
    const base = price(applied, metric.now), exit = price(applied, metric.exit);
    if (!Number.isFinite(base + exit) || base <= 0 || exit <= 0) return;
    parts.push({
      label,
      weight,
      base,
      unchanged: price(own, metric.exit),
      exit,
      bear: price(adjust(percentile(0.25)), metric.now),
      bull: price(adjust(percentile(0.75)), metric.now),
      median: s.median,
      applied,
      count: s.used.length,
      tickers: kept.map((x) => x.ticker).sort(),
    });
  }
  add("Forward EV/EBITDA", "ev_ebitda", t.ebitdaForecast, w.enterprise);
  add("Forward P/E", "forward_pe", t.eps, w.earnings);
  if (t.cash && shares && shares > 0) {
    add("Forward P/FCF", "p_fcf", { now: t.cash.now / shares, exit: t.cash.exit / shares }, w.cash);
  }
  if (profile === "software" && !parts.some(x => x.label === "Forward P/FCF")) {
    add("Forward EV/EBITDA", "ev_ebitda", t.ebitdaForecast, w.cash);
  }
  add("Forward EV/sales", "ev_sales", t.sales, w.sales);
  if (!parts.length) return null;
  const sum = parts.reduce((v, x) => v + x.weight, 0);
  const value = (key: "base" | "bear" | "bull" | "exit" | "unchanged") => parts.reduce((v, x) => v + x.weight * x[key] / sum, 0);
  return {
    profile,
    trialPeers: [...trialPeers].sort(),
    audit,
    basisConflict: basisConflict && parts.some((x) => x.label === "Forward P/E") &&
      parts.some((x) => x.label === "Forward EV/EBITDA"),
    parts,
    base: value("base"),
    unchanged: value("unchanged"),
    exit: value("exit"),
    bear: value("bear"),
    bull: value("bull"),
    forecast: { epsBasis: t.epsBasis, rollover: t.rollover, eps: t.eps, sales: t.sales, ebitda: t.ebitdaForecast, fy0: t.fy0, fy1: t.fy1 },
  };
}
