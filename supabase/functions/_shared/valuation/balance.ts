import type { AnalystInput } from "./engine.ts";
import { BALANCE as B, INDUSTRY_WEIGHTS, REVIEW } from "./config.ts";
import { isNum } from "./stats.ts";

function recent(stamp: string | null | undefined, asOf: string, hours: number) {
  if (!stamp) return false;
  const age = Date.parse(asOf) - Date.parse(stamp);
  return age >= 0 && age <= hours * 3600000;
}

// Use a single analyst series. Recommendations and price targets overlap,
// so the rating score is descriptive only and never enters the blend.
export function opinionScore(r: AnalystInput["recommendation"], asOf: string) {
  if (!r || !recent(r.period, asOf, 24 * B.ratingAgeDays)) return null;
  const counts = [r.strong_sell, r.sell, r.hold, r.buy, r.strong_buy];
  if (counts.some(n => !Number.isSafeInteger(n) || n < 0)) return null;
  const total = counts.reduce((a,b) => a + b, 0);
  if (total < B.minOpinions || !Number.isSafeInteger(total)) return null;
  return counts.reduce((sum,n,i) => sum + n * (i + 1), 0) / total;
}

export function guardedBlend(peer:number, mean:number, price:number, weight:number) {
  const target = peer + weight * (mean - peer);
  return Math.abs(target / price - 1) > Math.max(REVIEW.max_gap, Math.abs(peer / price - 1))
    ? null : target;
}

export function industryWeight(sic:number|null, asOf:string, rules=INDUSTRY_WEIGHTS) {
  const policy = sic === null ? null : rules[sic];
  const now = Date.parse(asOf);
  if (!policy || !(Date.parse(policy.effective)<=now && now<Date.parse(policy.expires)) ||
      !Number.isFinite(policy.analyst) || policy.analyst<0.1 || policy.analyst>0.9) return B.analyst;
  return policy.analyst;
}

export function balancedTarget(peer: number | null, price: number, analyst: AnalystInput, asOf: string, sic:number|null = null) {
  if (!isNum(peer) || peer <= 0 || !isNum(price) || price <= 0) return null;
  const result = (target: number, weight: number, reason: string | null) => ({
    target, analyst_weight: weight, upside: target / price - 1, reason,
  });
  const fallback = (reason: string) => result(peer, 0, reason);
  const t = analyst.targets;
  if (!t || !isNum(t.mean) || t.mean <= 0 || !isNum(t.count) ||
      !Number.isSafeInteger(t.count) || t.count < B.minOpinions)
    return fallback("Fewer than three verified analyst opinions or no usable mean.");
  if (!recent(analyst.retrieved_at, asOf, B.maxAgeHours))
    return fallback("No verified analyst snapshot from the last 48 hours.");
  const { mean, low, high } = t;
  if ((low !== null && (!isNum(low) || low <= 0 || low > mean)) ||
      (high !== null && (!isNum(high) || high < mean)))
    return fallback("The analyst range is inconsistent with its mean.");
  const gap = Math.abs(peer / mean - 1);
  if (gap > REVIEW.max_gap) return fallback("The estimates differ too much to blend.");
  const reason = t.count < B.fullOpinions ? "Analyst coverage is limited."
    : low === null || high === null ? "The analyst range is incomplete."
    : (high - low) / mean > B.maxRange ? "The analyst range spans more than half the mean."
    : gap > B.cautionGap ? "The peer estimate differs from the analyst mean by over 25%."
    : null;
  const weight = reason ? B.cautious : industryWeight(sic, asOf);
  const target = guardedBlend(peer, mean, price, weight);
  // Never create or amplify a move beyond the model's review threshold.
  if (target === null)
    return fallback("Blending would push the estimate further beyond the review limit.");
  return result(target, weight, reason);
}
