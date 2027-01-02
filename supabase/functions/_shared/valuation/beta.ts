import { BETA } from "./config.ts";
import { isNum, median } from "./stats.ts";

// Apply the same leverage gate before fetching a price history and when
// constructing the final beta. A debt-free company (zero) remains eligible.
export function usableLeverage(value: unknown): value is number {
  return isNum(value) && value >= 0;
}

export interface RawBeta { beta: number; standard_error: number; r_squared: number; observations: number }
export interface PeerBetaInput { ticker: string; beta: number | null; debt_to_equity: number | null; beta_source?: string }
export interface BetaSelection {
  used: "blume_adjusted" | "bottom_up"; value: number; reason: string;
  raw: RawBeta | null; raw_source: string; adjusted: number | null;
  bottom_up: { value: number; median_unlevered: number; company_debt_to_equity: number; tax_rate: number;
    peers: { ticker: string; levered_beta: number; debt_to_equity: number; unlevered_beta: number; beta_source?: string }[] } | null;
  bottom_up_unavailable_reason: string | null;
  rules: { raw_range: readonly [number, number]; max_standard_error: number; blume: string };
}

/** Simple returns from a close series. */
const returns = (c: number[]) => c.slice(1).map((v, i) => v / c[i] - 1);

/** OLS slope of stock returns on market returns with its standard error. Inputs are aligned close series. */
export function regressBeta(stock: number[], market: number[]): RawBeta | null {
  if (stock.length !== market.length) return null;
  const y = returns(stock), x = returns(market), n = y.length;
  if (n < BETA.min_observations || [...y, ...x].some(v => !isNum(v))) return null;
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxx += (x[i] - mx) ** 2; sxy += (x[i] - mx) * (y[i] - my); syy += (y[i] - my) ** 2; }
  if (sxx <= 0) return null;
  const beta = sxy / sxx, alpha = my - beta * mx;
  const sse = y.reduce((s, v, i) => s + (v - alpha - beta * x[i]) ** 2, 0);
  return { beta, standard_error: Math.sqrt(sse / (n - 2) / sxx), r_squared: syy > 0 ? 1 - sse / syy : 0, observations: n };
}

/** Align two {t, close} series on shared timestamps (month buckets). */
export function alignCloses(a: { t: number; c: number }[], b: { t: number; c: number }[]) {
  const key = (t: number) => { const d = new Date(t * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const mb = new Map(b.filter(p => isNum(p.c)).map(p => [key(p.t), p.c]));
  const pairs = a.filter(p => isNum(p.c) && mb.has(key(p.t))).map(p => [p.c, mb.get(key(p.t))!] as const);
  return { stock: pairs.map(p => p[0]), market: pairs.map(p => p[1]) };
}

export const blume = (raw: number) => BETA.blume_raw_weight * raw + (1 - BETA.blume_raw_weight);
export const unlever = (beta: number, de: number, t: number) => beta / (1 + (1 - t) * de);
export const relever = (bu: number, de: number, t: number) => bu * (1 + (1 - t) * de);

// A scheduled run can skip the peer chart requests only if the raw
// regression is already decisive. Keep full diagnostics for manual runs.
export function decisiveRawBeta(raw: RawBeta | null) {
  const [lo, hi] = BETA.raw_range;
  return raw !== null && isNum(raw.beta) && raw.beta >= lo && raw.beta <= hi &&
    isNum(raw.standard_error) && raw.standard_error >= 0 && raw.standard_error <= BETA.max_standard_error;
}

export function selectBeta(input: { raw: RawBeta | null; raw_source: string; fallback_raw?: number | null; peers: PeerBetaInput[]; company_debt_to_equity: number | null }): BetaSelection | null {
  const t = BETA.marginal_tax_rate, [lo, hi] = BETA.raw_range;
  const rawValue = input.raw?.beta ?? (isNum(input.fallback_raw) ? input.fallback_raw : null);
  const adjusted = isNum(rawValue) ? blume(rawValue) : null;
  const usable = input.peers.filter(p => isNum(p.beta) && p.beta > 0 && usableLeverage(p.debt_to_equity));
  let bottom_up: BetaSelection["bottom_up"] = null, bottom_up_unavailable_reason: string | null = null;
  if (!usableLeverage(input.company_debt_to_equity)) bottom_up_unavailable_reason = "Company market debt-to-equity unavailable";
  else if (usable.length < BETA.min_peers) bottom_up_unavailable_reason = `Only ${usable.length} peers with beta and debt-to-equity (need ${BETA.min_peers})`;
  else {
    const peers = usable.map(p => ({ ticker: p.ticker, levered_beta: p.beta!, debt_to_equity: p.debt_to_equity!, unlevered_beta: unlever(p.beta!, p.debt_to_equity!, t), beta_source: p.beta_source }));
    const bu = median(peers.map(p => p.unlevered_beta)) as number;
    bottom_up = { value: relever(bu, input.company_debt_to_equity, t), median_unlevered: bu, company_debt_to_equity: input.company_debt_to_equity, tax_rate: t, peers };
  }
  const outOfRange = isNum(rawValue) && (rawValue < lo || rawValue > hi);
  const highSe = input.raw !== null && input.raw.standard_error > BETA.max_standard_error;
  const trigger = !isNum(rawValue) ? "raw beta unavailable" : outOfRange ? `raw beta ${rawValue.toFixed(2)} is outside ${lo}–${hi}` : highSe ? `raw beta standard error ${input.raw!.standard_error.toFixed(2)} exceeds ${BETA.max_standard_error}` : null;
  const base = { raw: input.raw, raw_source: input.raw_source, adjusted, bottom_up, bottom_up_unavailable_reason,
    rules: { raw_range: BETA.raw_range, max_standard_error: BETA.max_standard_error, blume: `${BETA.blume_raw_weight} × raw + ${(1 - BETA.blume_raw_weight).toFixed(2)}` } };
  if (trigger && bottom_up) return { ...base, used: "bottom_up", value: bottom_up.value, reason: `Bottom-up peer beta used because ${trigger}.` };
  if (adjusted === null) return null;
  return { ...base, used: "blume_adjusted", value: adjusted,
    reason: trigger ? `Blume-adjusted beta used although ${trigger}; bottom-up unavailable (${bottom_up_unavailable_reason}).` : `Blume-adjusted beta used: raw beta is within ${lo}–${hi}${input.raw ? ` with standard error ${input.raw.standard_error.toFixed(2)}` : ""}.` };
}
