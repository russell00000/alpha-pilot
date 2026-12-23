import { PROJECTED as C } from "./config.ts";
import type { CompanyType } from "./config.ts";
import type { PeerMetrics, PeerMultipleKey, PeerStats } from "./engine.ts";

export interface Forecast {
  ticker: string;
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
export function calendarize(f: Forecast, asOf: string) {
  const days = (Date.parse(f.fy0) - Date.parse(asOf)) / 86400000;
  const period = (Date.parse(f.fy1) - Date.parse(f.fy0)) / 86400000;
  if (
    !Number.isFinite(days + period) || period < C.minDays || period > C.maxDays || days < 0 || days > C.maxDays ||
    !(f.price > 0)
  ) return null;
  const fraction = Math.min(1, days / C.yearDays);
  function roll(a: number | null, b: number | null) {
    if (
      !a || !b || a <= 0 || b <= 0 || !Number.isFinite(a + b) || b / a > C.maxAnnualRatio ||
      b / a < C.minAnnualRatio
    ) return null;
    // Calendarize the two reported fiscal estimates. Beyond FY1 fade the growth rate.
    const fy2 = b * (b / a) ** C.fade;
    return { now: fraction * a + (1 - fraction) * b, exit: fraction * b + (1 - fraction) * fy2 };
  }
  const sales = roll(f.sales0, f.sales1), eps = roll(f.eps0, f.eps1);
  function atMargin(metric: number | null) {
    if (!sales || !metric || !f.revenue || f.revenue <= 0) return null;
    const margin = metric / f.revenue;
    return margin >= C.minMargin && margin <= C.marginMax
      ? { now: margin * sales.now, exit: margin * sales.exit }
      : null;
  }
  return { ...f, sales, eps, ebitdaForecast: atMargin(f.ebitda), cash: atMargin(f.fcf) };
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
  stats: (p: PeerMetrics[], k: PeerMultipleKey) => PeerStats,
) {
  const profile = profileFor(type, input.sic);
  if (!profile || !input.forecasts?.length) return null;
  const rows = input.forecasts.flatMap((f) => calendarize(f, input.as_of) ?? []);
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
  const parts: {
    label: string;
    weight: number;
    base: number;
    bear: number;
    bull: number;
    exit: number;
    median: number;
    applied: number;
    count: number;
  }[] = [];
  const evBridge = input.net_claims, shares = input.diluted_shares;
  function add(label: string, key: PeerMultipleKey, metric: { now: number; exit: number } | null, weight: number) {
    if (!weight || !metric) return;
    const enterprise = key !== "forward_pe" && key !== "p_fcf";
    if (enterprise && (evBridge == null || !shares || shares <= 0)) return;
    const s = stats(mult, key);
    if (s.median === null || s.p25 === null || s.p75 === null) return;
    const price = (m: number, x: number) => enterprise ? (m * x - evBridge!) / shares! : m * x;
    // In thin baskets preserve part of the issuer premium or discount, symmetrically.
    const own = (enterprise ? input.price * shares! + evBridge! : input.price) / metric.now;
    if (!Number.isFinite(own) || own <= 0) return;
    const peerWeight = Math.min(1, s.used.length / C.fullPeerCount);
    const adjust = (m: number) => m ** peerWeight * own ** (1 - peerWeight);
    const applied = adjust(s.median);
    const base = price(applied, metric.now), exit = price(applied, metric.exit);
    if (!Number.isFinite(base + exit) || base <= 0 || exit <= 0) return;
    parts.push({
      label,
      weight,
      base,
      exit,
      bear: price(adjust(s.p25), metric.now),
      bull: price(adjust(s.p75), metric.now),
      median: s.median,
      applied,
      count: s.used.length,
    });
  }
  add("Forward EV/EBITDA", "ev_ebitda", t.ebitdaForecast, w.enterprise);
  add("Forward P/E", "forward_pe", t.eps, w.earnings);
  if (t.cash && shares && shares > 0) {
    add("Forward P/FCF", "p_fcf", { now: t.cash.now / shares, exit: t.cash.exit / shares }, w.cash);
  }
  add("Forward EV/sales", "ev_sales", t.sales, w.sales);
  if (!parts.length) return null;
  const sum = parts.reduce((v, x) => v + x.weight, 0);
  const value = (key: "base" | "bear" | "bull" | "exit") => parts.reduce((v, x) => v + x.weight * x[key] / sum, 0);
  return {
    profile,
    parts,
    base: value("base"),
    exit: value("exit"),
    bear: value("bear"),
    bull: value("bull"),
    forecast: { eps: t.eps, sales: t.sales, ebitda: t.ebitdaForecast, fy0: t.fy0, fy1: t.fy1 },
  };
}
