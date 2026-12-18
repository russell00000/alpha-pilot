import { BetaBuild } from "./BetaBuild";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { fmtCompactMoney, fmtMultiple, fmtPct, fmtPerShare, fmtSignedPct } from "@/lib/format";
import { MULTIPLE_LABELS, METHOD_FORMULAS, TYPE_LABELS, TYPE_MEANING, type PeerInputs, type ValuationMethod, type ValuationResult } from "@/lib/valuation";
import { cn } from "@/lib/utils";
import { Card, InfoTip, tone } from "./parts";
import FullModel from "./FullModel";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="relative border-l border-border pb-6 pl-6 last:pb-0">
      <span className="absolute -left-3 top-0 flex h-6 w-6 items-center justify-center rounded-full border border-primary/40 bg-background text-xs font-semibold text-primary">{n}</span>
      <h3 className="mb-2 text-sm font-semibold text-foreground">{title}</h3>
      <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </li>
  );
}

function PeerChips({ p, source }: { p: PeerInputs; source?: string }) {
  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap gap-1.5">
        {p.peers.map((x) => (
          <span key={x.ticker} title={x.reason ?? undefined} className={cn("rounded-md border px-2 py-0.5 text-xs tabular-nums", x.included ? "border-border bg-secondary/60 text-foreground" : "border-dashed border-border text-muted-foreground line-through")}>
            {x.ticker} {fmtMultiple(x.multiple)}
          </span>
        ))}
      </div>
      <p className="mt-1 text-xs">Median {MULTIPLE_LABELS[p.multiple_key] ?? p.multiple_key}: <span className="tabular-nums text-foreground">{fmtMultiple(p.median)}</span>{source && <> · Source: {source}</>}{p.peers.some((x) => !x.included) && " · struck-through peers were removed as outliers"}</p>
    </div>
  );
}

function classificationFacts(v: ValuationResult) {
  const m = v.classification.metrics ?? {};
  if (v.classification.type === "financial" || v.classification.type === "reit")
    return `SIC ${m.sic ?? "—"}${v.classification.sic_description ? ` (${v.classification.sic_description})` : ""}`;
  const parts = [
    m.revenue_cagr != null && `${m.years_used ?? 5}-yr revenue CAGR ${fmtPct(m.revenue_cagr, 0)}`,
    m.latest_growth != null && `latest growth ${fmtPct(m.latest_growth, 0)}`,
    m.growth_std != null && `growth volatility ${fmtPct(m.growth_std, 1)}`,
    m.margin_std != null && `EBIT margin volatility ${fmtPct(m.margin_std, 1)}`,
    m.latest_ebit != null && (m.latest_ebit > 0 ? "positive EBIT" : "negative EBIT"),
    m.positive_fcf_years != null && `positive FCF in ${m.positive_fcf_years} of ${m.fcf_years} years`,
  ].filter(Boolean);
  return parts.join(", ");
}

function MethodResult({ m, v }: { m: ValuationMethod; v: ValuationResult }) {
  const peerSource = v.peers.source ?? "automated peer screen";
  const dcf = v.dcf_model;
  return (
    <div className="rounded-lg border border-border bg-secondary/30 p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 font-medium text-foreground">{m.label}{!v.model_private && <InfoTip>{METHOD_FORMULAS[m.id] ?? m.label}</InfoTip>}</span>
        <span className="tabular-nums text-foreground">{fmtPerShare(m.value_per_share)}{m.status === "cross_check" && <span className="ml-1 text-xs text-muted-foreground">(cross-check)</span>}</span>
      </div>
      {(m.id === "dcf_gordon" || m.id === "dcf_exit") && dcf && (
        <ul className="mt-2 space-y-1 text-xs">
          <li>{dcf.projections.length}-year unlevered FCF{dcf.projections.length === 10 ? " (two-stage: years 6–10 fade to terminal growth)" : ""}: <span className="tabular-nums text-foreground">{dcf.projections.map((p) => fmtCompactMoney(p.ufcf, 1)).join(" → ")}</span></li>
          <li>WACC <span className="tabular-nums text-foreground">{fmtPct(dcf.wacc_build.wacc, 2)}</span> (risk-free {fmtPct(v.risk_free_rate?.rate ?? dcf.wacc_build.risk_free_rate, 2)} as of {v.risk_free_rate?.as_of ?? "—"}, beta {dcf.wacc_build.beta.toFixed(2)}, ERP {fmtPct(dcf.wacc_build.equity_risk_premium, 2)} {dcf.wacc_build.erp_fallback === false && dcf.wacc_build.erp_as_of ? `market-implied as of ${dcf.wacc_build.erp_as_of}` : "fallback"})</li>
          {dcf.wacc_build.beta_detail && <li><BetaBuild b={dcf.wacc_build.beta_detail} /></li>}
          {m.id === "dcf_gordon"
            ? <li>Terminal growth <span className="tabular-nums text-foreground">{fmtPct(dcf.terminal.growth_rate, 1)}</span> · terminal value is <span className="tabular-nums text-foreground">{fmtPct(m.tv_pct)}</span> of enterprise value</li>
            : <li>Exit multiple <span className="tabular-nums text-foreground">{fmtMultiple(m.inputs.exit_multiple_base)}</span> ({m.inputs.exit_multiple_source}) · terminal value is <span className="tabular-nums text-foreground">{fmtPct(m.tv_pct)}</span> of enterprise value</li>}
        </ul>
      )}
      {m.inputs.components?.length > 0 && <div className="space-y-1">
        <p>Peer blend · {m.inputs.profile}</p>
        {m.inputs.components.map((part: {label: string; weight: number; value: number}) =>
          <div className="flex flex-wrap justify-between gap-2 tabular-nums" key={part.label}>
            <span>{part.label}</span><span>{fmtPct(part.weight, 1)} · {fmtPerShare(part.value)}</span>
          </div>)}
      </div>}
      {m.inputs.sub_methods && Object.values(m.inputs.sub_methods as Record<string, PeerInputs | null>).filter((p): p is PeerInputs => !!p && Array.isArray(p.peers)).map((p) => <PeerChips key={p.multiple_key} p={p} source={peerSource} />)}
      {m.inputs.peers && <PeerChips p={m.inputs as unknown as PeerInputs} source={peerSource} />}
      {m.id === "dcf_exit" && m.inputs.peer_ev_ebitda && <PeerChips p={m.inputs.peer_ev_ebitda} source={peerSource} />}
    </div>
  );
}

function AnalystBar({ v }: { v: ValuationResult }) {
  const r = v.analyst.recommendation;
  if (!r || !r.total) return <p>Analyst recommendations: not available.</p>;
  const parts = [["Most positive", r.strong_buy, "bg-success"], ["Positive", r.buy, "bg-success/60"], ["Neutral", r.hold, "bg-muted-foreground/50"], ["Negative", r.sell, "bg-destructive/60"], ["Most negative", r.strong_sell, "bg-destructive"]] as const;
  return (
    <div>
      <p>Analyst opinion mix ({r.total} opinions, {r.period}; from most to least positive):</p>
      <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-secondary">{parts.map(([l, n, c]) => n > 0 && <div key={l} className={c} style={{ width: `${(n / r.total) * 100}%` }} />)}</div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">{parts.map(([l, n]) => <span key={l}>{l} <span className="tabular-nums text-foreground">{n}</span></span>)}</div>
    </div>
  );
}

function whatWouldChange(v: ValuationResult): string[] {
  const out: string[] = [];
  const c = v.confidence.metrics;
  if (c.data_completeness < 1) out.push("Data for the dropped methods, so more of the intended blend can be used.");
  if (c.method_spread != null && c.method_spread >= 0.35) out.push("Closer agreement between methods — today they are spread across " + fmtPct(c.method_spread, 0) + " of fair value.");
  if (c.dcf_terminal_value_share != null && c.dcf_terminal_value_share >= 0.75) out.push("Less reliance on terminal value — it is " + fmtPct(c.dcf_terminal_value_share, 0) + " of DCF enterprise value.");
  if (v.dcf_model?.wacc_build.cost_of_debt_estimated) out.push("Disclosed interest expense, replacing the estimated cost of debt.");
  if (v.classification.type === "unprofitable_growth") out.push("Sustained positive earnings or cash flow; confidence is capped at Low until then.");
  if (v.classification.flags?.length) out.push("Another downturn would point to a cyclical business, which we value on average (mid-cycle) margins rather than today's.");
  if (!out.length) out.push("Large changes in reported results, peer multiples or interest rates would move the value; each input is shown above.");
  return out;
}

export default function HowWeValued({ v }: { v: ValuationResult }) {
  const [open, setOpen] = useState(false);
  const type = v.classification.type;
  const used = v.methods.filter((m) => m.status === "used" && m.weight > 0);
  const dropped = v.methods.filter((m) => m.status === "dropped");
  const flagged = v.methods.filter((m) => m.status === "flagged");
  const checks = v.methods.filter((m) => m.status === "cross_check");
  const noDcf = type === "financial" || type === "reit";
  return (
    <Card title={`How we valued ${v.ticker}`}>
      <ol className="ml-3">
        <Step n={1} title="What kind of company this is">
          <p><span className="text-foreground">{classificationFacts(v)}</span> → <span className="font-medium text-primary">{TYPE_LABELS[type] ?? type}</span>.</p>
          {!v.model_private && <p className="text-xs">Rule: {v.classification.rule}</p>}
          {v.classification.flags?.map((f) => <p key={f} className="text-warning" data-testid="classification-flag">{f}</p>)}
          {!v.model_private && v.classification.hysteresis && <p className="text-xs">{v.classification.hysteresis.note}</p>}
          <p>{TYPE_MEANING[type]}</p>
        </Step>
        <Step n={2} title="Methods we used and why">
          <ul className="space-y-1">{used.map((m) => <li key={m.id}><span className="text-foreground">{m.label}</span> — weight <span className="tabular-nums text-foreground">{fmtPct(m.weight, 0)}</span>{Math.abs(m.weight - m.default_weight) > 1e-9 && <> (default {fmtPct(m.default_weight, 0)})</>}</li>)}</ul>
          {checks.length > 0 && <p>Cross-checks shown with no weight: {checks.map((m) => m.label).join(", ")}.</p>}
          {dropped.length > 0 && <ul className="space-y-1">{dropped.map((m) => <li key={m.id}><span className="text-foreground">{m.label}</span> dropped: {m.reason}</li>)}</ul>}
          {flagged.length > 0 && <ul className="space-y-1" data-testid="flagged-methods">{flagged.map((m) => <li key={m.id}><span className="text-foreground">{m.label}</span> <span className="text-warning">flagged by a sanity check</span> ({fmtPerShare(m.value_per_share)}, weight 0): {m.reason}</li>)}</ul>}
          {v.weights.renormalization_notes.map((n) => <p key={n} className="text-xs">{n}</p>)}
          {noDcf && <p>No discounted cash flow model: {type === "financial" ? "a bank's debt and deposits are its operating business, so free cash flow to the firm isn't meaningful." : "REIT cash flow is better measured by funds from operations than by free cash flow after property spending."}</p>}
        </Step>
        <Step n={3} title="What each method says">
          <div className="space-y-2">{[...used, ...checks].map((m) => <MethodResult key={m.id} m={m} v={v} />)}</div>
        </Step>
        <Step n={4} title="Blend → fair value">
          {v.fair_value != null ? (
            <p className="tabular-nums text-foreground">
              {used.map((m, i) => <span key={m.id}>{i > 0 && " + "}{fmtPct(m.weight, 0)} × {fmtPerShare(m.value_per_share)}</span>)} = <span className="hero-number font-semibold">{fmtPerShare(v.fair_value)}</span>
            </p>
          ) : <p>No method had enough data to produce a value.</p>}
        </Step>
        <Step n={5} title="Compared with the market">
          <p>Current price <span className="tabular-nums text-foreground">{fmtPerShare(v.price.value)}</span>{v.price.as_of && <> ({new Date(v.price.as_of).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · {v.price.source.replace(/[()]/g, "")})</>} · our fair value is <span className={cn("tabular-nums", tone(v.upside))}>{fmtSignedPct(v.upside)}</span> from it.</p>
          {v.model_private && v.reverse_dcf?.implied_cagr_5y != null && <p data-testid="reverse-dcf">Today's price implies about <span className="text-foreground tabular-nums">{fmtPct(v.reverse_dcf.implied_cagr_5y, 1)}</span> annual revenue growth for 5 years; our base case assumes <span className="text-foreground tabular-nums">{fmtPct(v.reverse_dcf.base_cagr_5y, 1)}</span>{v.reverse_dcf.expectation === "above" ? ", above what the market expects" : v.reverse_dcf.expectation === "below" ? ", below what the market expects" : v.reverse_dcf.expectation === "in_line" ? ", in line with what the market expects" : ""}.</p>}
          {!v.model_private && v.review?.required && <p className="text-warning" data-testid="review-status">Needs review ({v.review.status}): {v.review.reason} The public sees "Valuation under review" until an admin approves it on the model page.</p>}
          {!v.model_private && v.reverse_dcf && <p data-testid="reverse-dcf">Reverse DCF: <span className={cn("text-foreground", v.reverse_dcf.flagged && "text-warning")}>{v.reverse_dcf.text}</span> <span className="text-xs">At our WACC {fmtPct(v.reverse_dcf.wacc, 2)} and EBIT margin {fmtPct(v.reverse_dcf.ebit_margin, 1)}{v.reverse_dcf.flagged ? `; gap is over ${fmtPct(v.reverse_dcf.gap_limit, 0)}, so confidence was lowered` : ""}.</span></p>}
          <AnalystBar v={v} />
          {v.analyst.targets
            ? <p>Analyst price targets: mean {fmtPerShare(v.analyst.targets.mean)}, low {fmtPerShare(v.analyst.targets.low)}, high {fmtPerShare(v.analyst.targets.high)}.</p>
            : <p>Analyst price targets: {v.analyst.targets_reason ?? "not available on current data plan"}.</p>}
        </Step>
        <Step n={6} title="How confident we are and what would change it">
          <p><span className="text-foreground">{v.confidence.level} confidence.</span> {v.confidence.reasons.join(" ")}</p>
          <ul className="list-disc space-y-1 pl-4">{whatWouldChange(v).map((t) => <li key={t}>{t}</li>)}</ul>
          {v.warnings.length > 0 && <ul className="space-y-1 text-xs text-warning">{v.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </Step>
      </ol>
      {v.dcf_model ? (
        <div className="mt-5">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
            {open ? "Hide the full model" : "See the full model"}<ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </button>
          {open && <FullModel m={v.dcf_model} exitSource={v.methods.find((m) => m.id === "dcf_exit")?.inputs.exit_multiple_source ?? "peer median EV/EBITDA"} />}
        </div>
      ) : noDcf || v.model_private ? null : <p className="mt-5 text-xs text-muted-foreground">The full DCF model isn't available for this company: {v.methods.find((m) => m.id === "dcf_gordon")?.reason ?? "DCF inputs unavailable"}.</p>}
    </Card>
  );
}
