import { fmtPct, fmtPerShare, fmtSignedPct } from "@/lib/format";
import type { ValuationResult } from "@/lib/valuation";

export default function TargetSummary({ v }: { v: ValuationResult }) {
  const blend = v.balanced_12m;
  const weight = blend?.analyst_weight ?? 0;
  const rating = v.analyst.recommendation;
  const mean = v.analyst.targets?.mean;
  return (
    <>
      {blend && v.peer_target_12m != null && (
        <div className="mb-4 rounded-xl border border-border bg-secondary/30 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {weight > 0 ? "Balanced target" : "Peer model only"}
              </p>
              <p className="mt-1 text-3xl font-semibold tabular-nums" data-testid="balanced-target">
                {fmtPerShare(blend.target)}
              </p>
            </div>
            <p className="text-sm tabular-nums">{fmtSignedPct(blend.upside)} vs. {fmtPerShare(v.price.value)} at valuation</p>
          </div>
          {weight > 0 && (
            <div className="mt-4">
              <div className="flex h-1.5 overflow-hidden rounded-full bg-muted-foreground/40" aria-hidden="true">
                <span className="bg-primary" style={{ width: fmtPct(1 - weight, 0) }} />
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
                <span>{fmtPct(1 - weight, 0)} Vantage peer model</span>
                <span>{fmtPct(weight, 0)} analyst mean</span>
              </div>
            </div>
          )}
          {blend.reason && <p className="mt-2 text-sm text-muted-foreground">{blend.reason}</p>}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <div><p className="text-sm text-muted-foreground">Peer model</p>
          <strong>{v.peer_target_12m == null ? "Unavailable" : fmtPerShare(v.peer_target_12m)}</strong></div>
        <div><p className="text-sm text-muted-foreground">Analyst mean</p>
          <strong>{mean != null && mean > 0 ? fmtPerShare(mean) : "Unavailable"}</strong></div>
        <div><p className="text-sm text-muted-foreground">Peer gap vs. analysts</p>
          <strong>{v.peer_target_12m != null && mean != null && mean > 0
            ? fmtSignedPct(v.peer_target_12m / mean - 1) : "—"}</strong></div>
      </div>
      {v.analyst_score != null && rating && (
        <p className="mt-4 text-sm">
          <strong>Analyst sentiment {v.analyst_score.toFixed(2)} / 5</strong>
          <span className="text-muted-foreground"> · {rating.total} Finnhub opinions · {rating.period}</span>
          <span className="mt-1 block text-muted-foreground">
            Vantage averages ratings from 1 (most negative) to 5 (most positive). A score of 3 is neutral.
            Ratings don’t add extra weight to the price target.
          </span>
        </p>
      )}
    </>
  );
}
