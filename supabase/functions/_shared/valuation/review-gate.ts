// Pure: decides whether a cached valuation is withheld ("Valuation under review") until an admin approves it.
import { REVIEW } from "./config.ts";
export const UNDER_REVIEW = "Valuation under review";
export type Approval = { status: string; approved_fair_value: number | null };
/** True when the result requires review and no approval within REVIEW.approval_tolerance of its fair value exists. */
export function heldForReview(required: unknown, fairValue: unknown, approval: Approval | null | undefined) {
  if (required !== true && required !== "true") return false;
  const fv = Number(fairValue), ok = approval?.status === "approved" && Number.isFinite(Number(approval.approved_fair_value)) && Number.isFinite(fv)
    && Math.abs(fv / Number(approval.approved_fair_value) - 1) <= REVIEW.approval_tolerance;
  return !ok;
}
