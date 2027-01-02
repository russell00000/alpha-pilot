import { fmtPerShare, fmtSignedPct } from "@/lib/format";
import type { ValuationResult } from "@/lib/valuation";
import { cn } from "@/lib/utils";
import { tone } from "./parts";

export default function ValueComparison({v}:{v:ValuationResult}) {
  const date = new Date(v.as_of);
  const targetMonth = date.toLocaleDateString("en-US", {month:"short",year:"numeric"});
  const estimate = v.balanced_12m;
  const hasPeer = v.peer_target_12m != null && Number.isFinite(v.peer_target_12m) && v.peer_target_12m>0;
  const target = hasPeer ? (estimate?.target ?? v.peer_target_12m) : null;
  const valid = target != null && Number.isFinite(target) && target>0;
  const move = valid && v.price.value>0 ? target / v.price.value - 1 : null;
  const future = new Date(date.getFullYear()+1,date.getMonth(),1).toLocaleDateString("en-US",{month:"short",year:"numeric"});
  return (
    <div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Fair value per share · {targetMonth}</p>
          <p className="hero-number mt-1 break-words text-4xl font-semibold tabular-nums sm:text-5xl" data-testid="fair-value">{fmtPerShare(v.fair_value)}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            <span className={cn("font-semibold tabular-nums", tone(v.upside))} data-testid="upside">{fmtSignedPct(v.upside)}</span>{" "}
            estimated value relative to the share price
          </p>
        </div>
        <div className="min-w-0 border-t border-border pt-4 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">12-month price target · {future}</p>
          {valid ? <>
            <p className="hero-number mt-1 break-words text-4xl font-semibold tabular-nums sm:text-5xl" data-testid="headline-target">{fmtPerShare(target)}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {move !== null && <span className={cn("font-semibold tabular-nums",tone(move))}>{fmtSignedPct(move)} </span>}
              {estimate && estimate.analyst_weight>0 ? "based on peers and analyst estimates" : "based on the peer model"}
            </p>
          </> : <p className="mt-2 text-sm text-muted-foreground">Unavailable · {v.peer_target_reason || "Insufficient verified inputs for a 12-month estimate."}</p>}
        </div>
      </div>
      <p className="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">
        Share price at valuation <strong className="tabular-nums text-foreground">{fmtPerShare(v.price.value)}</strong>. The valuation verdict compares this price with fair value.
      </p>
    </div>
  );
}
