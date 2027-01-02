import { fmtPerShare, fmtSignedPct } from "@/lib/format";
import type { ValuationResult } from "@/lib/valuation";
import { cn } from "@/lib/utils";
import { Card, tone } from "./parts";

/**
 * Our 12-month target next to the analyst consensus, and the gap between them.
 *
 * The engine has computed both sides for a long time, and TargetSummary has rendered
 * them as three columns -- peer model, analyst mean, peer gap. But that grid sat inside
 * the "how we estimated the target" card, among the sensitivity trials and the screened
 * peer list, so the single most differentiating number on the page -- whether we disagree
 * with the street, and by how much -- read as a footnote to the methodology.
 *
 * It is the answer to "why use you instead of a broker's page", so it is shown plainly,
 * above the fold, and never folded away. The full blend, the weighting bar and the
 * sentiment score stay in the workings.
 */
export default function StreetCompare({ v }: { v: ValuationResult }) {
  const ours = v.balanced_12m?.target ?? v.peer_target_12m;
  const mean = v.analyst.targets?.mean;
  const count = v.analyst.targets?.count;
  const haveBoth = ours != null && ours > 0 && mean != null && mean > 0;
  const gap = haveBoth ? ours / mean - 1 : null;

  if (ours == null || ours <= 0) return null;

  return (
    <Card title="Our target, and the street's">
      <div className="grid gap-5 sm:grid-cols-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Vantage 12-month target</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{fmtPerShare(ours)}</p>
        </div>
        <div className="sm:border-l sm:border-border sm:pl-5">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Analyst consensus</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
            {mean != null && mean > 0 ? fmtPerShare(mean) : "Unavailable"}
          </p>
          {count != null && mean != null && mean > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">{count} analyst opinions</p>
          )}
        </div>
        <div className="sm:border-l sm:border-border sm:pl-5">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">We are</p>
          <p className={cn("mt-1 text-2xl font-semibold tabular-nums", gap == null ? "text-foreground" : tone(gap))}>
            {gap == null ? "—" : fmtSignedPct(gap)}
          </p>
          {gap != null && (
            <p className="mt-1 text-xs text-muted-foreground">
              {Math.abs(gap) < 0.05 ? "broadly in line with the street" : gap > 0 ? "more optimistic than the street" : "more cautious than the street"}
            </p>
          )}
        </div>
      </div>
      {!haveBoth && (
        <p className="mt-4 text-sm text-muted-foreground">
          {v.analyst.targets_reason ?? "Analyst targets are unavailable for this security, so there is nothing to compare against."}
        </p>
      )}
    </Card>
  );
}
