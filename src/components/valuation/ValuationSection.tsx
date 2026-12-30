import { fmtPerShare, fmtSignedPct } from "@/lib/format";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/motion/Reveal";
import { Skeleton } from "@/components/ui/skeleton";
import { useValuation, ValuationError } from "@/lib/valuation";
import ValuationCard from "./ValuationCard";
import HowWeValued from "./HowWeValued";
import { FootballField, ScenarioCards, ScenarioCone } from "./ScenarioViews";
import { Card } from "./parts";

export default function ValuationSection({ ticker, week52 }: { ticker: string; week52: { low: number; high: number } | null }) {
  const q = useValuation(ticker);
  if (q.isPending) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading valuation">
        <Card title="Our valuation"><Skeleton className="h-12 w-48" /><Skeleton className="mt-3 h-4 w-64" /><Skeleton className="mt-6 h-3 w-full" /></Card>
        <Card title={`How we valued ${ticker}`}><div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div></Card>
      </div>
    );
  }
  if (q.isError) {
    const signin = q.error instanceof ValuationError && q.error.kind === "signin";
    return (
      <Card title="Our valuation">
        <p className="text-sm text-muted-foreground">{q.error.message}</p>
        <div className="mt-3">{signin ? <Button asChild size="sm"><Link to="/auth">Sign in</Link></Button> : <Button size="sm" variant="outline" onClick={() => q.refetch()}>Try again</Button>}</div>
      </Card>
    );
  }
  const v = q.data;
  if (v.verdict.label === "Valuation under review") {
    return (
      <Card title="Our valuation">
        <p className="text-sm text-foreground" data-testid="verdict">Valuation under review</p>
        <p className="mt-1 text-sm text-muted-foreground">Our model's result for {v.ticker} is unusually far from the market price, so we're checking it before showing it.</p>
      </Card>
    );
  }
  if (v.fair_value == null) {
    return (
      <Card title="Our valuation">
        <p className="text-sm text-foreground">We can't compute a valuation for {v.ticker} right now.</p>
        <p className="mt-1 text-sm text-muted-foreground">Missing or insufficient inputs by method:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">{v.methods.filter((m) => m.reason).map((m) => <li key={m.id}><span className="text-foreground">{m.label}:</span> {m.reason}</li>)}</ul>
      </Card>
    );
  }
  return (
    <div className="space-y-6">
      {v.peer_target_12m === undefined && (
        <p role="status" className="text-sm text-muted-foreground">An earlier valuation service is responding. The 12-month peer model is pending deployment.</p>
      )}
      <Reveal><ValuationCard v={v} /></Reveal>
      <Card title="12-month price comparison">
        <div className="grid gap-4 sm:grid-cols-3">
          <div><p className="text-sm text-muted-foreground">Vantage estimate</p>
            <strong>{v.peer_target_12m == null ? "Unavailable" : fmtPerShare(v.peer_target_12m)}</strong></div>
          <div><p className="text-sm text-muted-foreground">Analyst mean</p>
            <strong>{v.analyst.targets?.mean > 0 ? fmtPerShare(v.analyst.targets.mean) : "Unavailable"}</strong></div>
          <div><p className="text-sm text-muted-foreground">Difference from mean</p>
            <strong>{v.peer_target_12m != null && v.analyst.targets?.mean > 0
              ? fmtSignedPct(v.peer_target_12m / v.analyst.targets.mean - 1) : "—"}</strong></div>
        </div>
        {v.target_steps && v.peer_target_12m != null && (
          <div className="mt-4 border-y border-border py-3 text-sm">
            <h4 className="font-medium">What drives the 12-month target?</h4>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <div>Current price <strong>{fmtPerShare(v.price.value)}</strong></div>
              <div>Forecast at today’s multiples <strong>{fmtPerShare(v.target_steps.unchanged)}</strong></div>
              <div>After peer adjustment <strong>{fmtPerShare(v.target_steps.peers)}</strong></div>
            </div>
            <p className="mt-2 text-muted-foreground">
              Forecasts alone imply {fmtSignedPct(v.target_steps.unchanged / v.price.value - 1)} at unchanged multiples.
              {" "}Peer comparisons then change that estimate by {fmtSignedPct(v.target_steps.peers / v.target_steps.unchanged - 1)}.
              {!!v.target_history_weight && <> Including company history brings the target to {fmtPerShare(v.peer_target_12m)}.</>}
            </p>
            {v.target_stability && <p className="mt-2">
              <strong>Peer sensitivity</strong> · We removed one eligible peer at a time and reran the peer estimate, before blending in company history.
              {" "}{v.target_stability.failed === v.target_stability.trials
                ? <>All {v.target_stability.trials} trials failed to produce a peer estimate. Every eligible peer is essential, so this estimate is fragile.</>
                : v.target_stability.failed > 0
                  ? <>{v.target_stability.failed} of {v.target_stability.trials} trials failed to produce a peer estimate.</>
                  : <>All {v.target_stability.trials} trials still produced a peer estimate.</>}
              {v.target_stability.max_change != null && <> The largest move among valid trials was {(100 * v.target_stability.max_change).toFixed(1)}%.</>}
            </p>}
          </div>
        )}
        <p className="mt-3 text-sm text-muted-foreground">
          {v.target_basis ? <>The 12-month estimate uses {v.target_basis}. Fiscal forecasts are aligned to the next 12 months and rolled forward one year. Smaller or less comparable groups retain more of the company’s own multiple, making the estimate more sensitive to the current share price. </> : v.peer_target_12m != null ? "The fallback uses the geometric mean of company and adjusted peer forward P/E. " : null}
          {!!v.target_history_weight && <>The company’s historical EV/EBITDA applied to next year’s EBITDA contributes {Math.round(100*v.target_history_weight)}% of the target. </>}
          Today’s fair value above blends the available valuation methods.
          {v.peer_target_12m == null && (" " + (v.peer_target_reason ?? "A peer estimate requires adequate data and passing review checks."))}
        </p>
        {v.target_peers?.length > 0 && (
          <div className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
            <p className="font-medium">Peers used after screening</p>
            {v.target_peers.map(p=><p key={p.label} className="text-muted-foreground">
              <span className="font-medium text-foreground">{p.label}</span> · {p.tickers.join(", ")}
            </p>)}
          </div>
        )}
        {v.earnings_basis_conflict && <p className="mt-2 text-sm text-muted-foreground">Forecast earnings imply more income than the constant-margin EBITDA estimate. The model gives EBITDA less weight because these accounting measures may differ.</p>}
        {v.large_move && <p className="mt-2 text-sm text-amber-500">Large projected move. At least two peer methods agree, but the estimate differs from the share price by over 40%. Check the growth assumptions.</p>}
        {v.analyst.targets && <p className="mt-2 text-xs text-muted-foreground">
          {v.analyst.source}{v.analyst.targets.count != null && ` · ${v.analyst.targets.count} analyst opinions`}
        </p>}
        {v.peer_target_12m != null && v.analyst.targets?.mean > 0 &&
          Math.abs(v.peer_target_12m / v.analyst.targets.mean - 1) > 0.25 &&
          <p className="mt-2 text-sm text-amber-500">Review the assumptions. The peer estimate differs from the analyst mean by more than 25%.</p>}
        <a className="mt-2 inline-block text-sm underline" target="_blank" rel="noopener noreferrer"
          href={`https://stockanalysis.com/stocks/${encodeURIComponent(v.ticker.toLowerCase().split(".").join("-"))}/forecast/`}>
          Check {v.ticker} forecasts on Stock Analysis ↗
        </a>
      </Card>
      <Reveal><HowWeValued v={v} /></Reveal>
      <Reveal><ScenarioCards v={v} /></Reveal>
      <Reveal><FootballField v={v} week52={week52} /></Reveal>
      <Reveal><ScenarioCone v={v} /></Reveal>
    </div>
  );
}
