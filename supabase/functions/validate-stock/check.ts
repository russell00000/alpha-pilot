import { MODEL_VERSION, TARGET_REVISION } from "../_shared/valuation/config.ts";

export function validationStatus(symbol: string, v: {
  listed_peers_version?: number; ticker?: string; engine_version?: string; target_revision?: string;
  review?: { required?: boolean }; peer_target_12m?: number | null;
}) {
  if (v.listed_peers_version !== 1 || v.engine_version !== MODEL_VERSION || v.target_revision !== TARGET_REVISION) return "wrong_version";
  if (v.ticker !== symbol.toUpperCase().replaceAll(".", "-") || typeof v.review?.required !== "boolean") return "provider_error";
  if (v.review.required) return "held";
  if (v.peer_target_12m === null) return "no_peer_target";
  return Number.isFinite(v.peer_target_12m) && v.peer_target_12m! > 0 ? "evaluated" : "provider_error";
}
