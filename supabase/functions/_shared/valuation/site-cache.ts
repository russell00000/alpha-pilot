import { MODEL_VERSION, TARGET_REVISION } from "./config.ts";
import { afterEvent } from "../validation-budget.ts";

export const SITE_TTL = 10 * 60_000;
type Snapshot = {
  ticker?: string; engine_version?: string; target_revision?: string; as_of?: string;
  site_cache?: { consensus: string | null; invalidated: string | null };
  calculation_started_at?: string; review?: { required?: boolean };
  price?: { value?: number };
};
// Only successful ordinary valuations can be reused during the news cooldown.
// Approval and public redaction must still be evaluated by the caller.
export function freshSiteResult(result: Snapshot | undefined, ticker: string, now: number,
  consensus: string | null, invalidated: string | null) {
  if (!result?.site_cache || result.ticker !== ticker || result.engine_version !== MODEL_VERSION ||
      result.target_revision !== TARGET_REVISION || typeof result.review?.required !== "boolean" ||
      !(Number.isFinite(result.price?.value) && result.price!.value! > 0)) return false;
  const start = Date.parse(result.calculation_started_at ?? "");
  const end = Date.parse(result.as_of ?? "");
  return start <= end && end <= now && now - end < SITE_TTL &&
    result.site_cache.consensus === consensus && result.site_cache.invalidated === invalidated &&
    afterEvent(result.calculation_started_at ?? null, invalidated);
}
