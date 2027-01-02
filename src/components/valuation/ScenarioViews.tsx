import { fmtMultiple, fmtPct, fmtPerShare, fmtSignedPct } from "@/lib/format";
import type { ScenarioName, ValuationResult } from "@/lib/valuation";
import { cn } from "@/lib/utils";
import { Card, tone } from "./parts";

const NAMES: ScenarioName[] = ["bear", "base", "bull"];
const TITLE: Record<ScenarioName, string> = { bear: "Bear", base: "Base", bull: "Bull" };

export function ScenarioCards({ v }: { v: ValuationResult }) {
  if (!NAMES.every(n => v.scenarios?.[n])) return null;
  return (
    <Card title="Scenarios">
      <div className="grid gap-3 md:grid-cols-3">
        {NAMES.map((n) => {
          const s = v.scenarios[n], a = s.assumptions ?? {}, d = a.dcf_assumptions;
          return (
            <div key={n} className={cn("rounded-lg border p-4", n === "base" ? "border-primary/40 bg-primary/5" : "border-border bg-secondary/30")} data-testid={`scenario-${n}`}>
              <div className="flex items-baseline justify-between">
                <span className="text-xs uppercase tracking-wider text-muted-foreground">{TITLE[n]} · {fmtPct(s.probability, 0)}</span>
                <span className={cn("text-sm tabular-nums", tone(s.move))}>{fmtSignedPct(s.move)}</span>
              </div>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground" data-testid={`scenario-${n}-value`}>{fmtPerShare(s.value)}</p>
              <dl className="mt-3 space-y-1 text-xs">
                {d && <>
                  <div className="flex justify-between"><dt className="text-muted-foreground">Revenue growth (yr 1)</dt><dd className="tabular-nums">{fmtPct(d.revenue_growth_rate)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">EBIT margin</dt><dd className="tabular-nums">{fmtPct(d.ebit_margin)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">WACC</dt><dd className="tabular-nums">{fmtPct(d.wacc, 2)}</dd></div>
                </>}
                {a.exit_multiple != null && <div className="flex justify-between"><dt className="text-muted-foreground">Exit multiple</dt><dd className="tabular-nums">{fmtMultiple(a.exit_multiple)}</dd></div>}
                <div className="flex justify-between"><dt className="text-muted-foreground">Peer multiple percentile</dt><dd className="tabular-nums">{fmtPct(a.peer_multiple_percentile, 0)}</dd></div>
                {!d && <p className="pt-1 text-muted-foreground">No DCF in this valuation; scenarios move peer multiples only.</p>}
              </dl>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        Probability-weighted value ({NAMES.map((n) => fmtPct(v.probability_weights[n], 0)).join(" / ")}):{" "}
        <span className="font-semibold tabular-nums text-foreground" data-testid="probability-weighted">{fmtPerShare(v.probability_weighted_value)}</span>
      </p>
    </Card>
  );
}

interface Range { label: string; lo: number; hi: number; mid?: number | null; kind: "method" | "analyst" | "range" }

export function FootballField({ v, week52 }: { v: ValuationResult; week52: { low: number; high: number } | null }) {
  const rows: Range[] = [];
  for (const m of v.methods) {
    if (m.status === "dropped" || m.value_per_share == null) continue;
    const vals = [m.scenarios?.bear, m.scenarios?.base, m.scenarios?.bull].filter((x): x is number => Number.isFinite(x));
    if (vals.length < 2) continue;
    rows.push({ label: m.label, lo: Math.min(...vals), hi: Math.max(...vals), mid: m.value_per_share, kind: "method" });
  }
  const t = v.analyst.targets;
  if (t?.low != null && t?.high != null) rows.push({ label: "Analyst targets", lo: t.low, hi: t.high, mid: t.mean, kind: "analyst" });
  if (week52) rows.push({ label: "52-week range", lo: week52.low, hi: week52.high, kind: "range" });
  if (!rows.length) return null;
  const all = rows.flatMap((r) => [r.lo, r.hi]).concat([v.price.value, v.fair_value ?? v.price.value]);
  const min = Math.min(...all), max = Math.max(...all), pad = (max - min) * 0.06 || 1;
  const lo = Math.max(0, min - pad), hi = max + pad;
  const pos = (x: number) => `${((x - lo) / (hi - lo)) * 100}%`;
  const step = niceStep((hi - lo) / 5), ticks: number[] = [];
  for (let x = Math.ceil(lo / step) * step; x <= hi; x += step) ticks.push(x);
  const fmtTick = (x: number) => `$${x.toLocaleString("en-US", { maximumFractionDigits: step < 1 ? 2 : 0 })}`;
  return (
    <Card title="Football field">
      <div className="relative pt-5">
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.label} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
              <span className="truncate text-xs text-muted-foreground" title={r.label}>{r.label}</span>
              <div className="group/bar relative h-6" tabIndex={0} aria-label={`${r.label}: low ${fmtPerShare(r.lo)}, high ${fmtPerShare(r.hi)}`}>
                <div className={cn("absolute top-1/2 h-3 -translate-y-1/2 rounded-sm", r.kind === "method" ? "bg-primary/35" : r.kind === "analyst" ? "bg-warning/35" : "bg-muted-foreground/30")}
                  style={{ left: pos(r.lo), width: `calc(${pos(r.hi)} - ${pos(r.lo)})`, minWidth: 2 }}
                  title={`${fmtPerShare(r.lo)} – ${fmtPerShare(r.hi)}`} />
                <div role="tooltip" className="pointer-events-none absolute -top-7 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs tabular-nums text-popover-foreground shadow group-hover/bar:block group-focus/bar:block"
                  style={{ left: `calc((${pos(r.lo)} + ${pos(r.hi)}) / 2)` }}>
                  Low {fmtPerShare(r.lo)} · High {fmtPerShare(r.hi)}{r.mid != null ? ` · Base ${fmtPerShare(r.mid)}` : ""}
                </div>
                {r.mid != null && <div className="absolute top-1/2 h-4 w-0.5 -translate-y-1/2 bg-foreground/70" style={{ left: pos(r.mid) }} />}
              </div>
            </div>
          ))}
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-0 left-[calc(9rem+0.75rem)] sm:left-[calc(14rem+0.75rem)]">
          <div className="absolute inset-y-0 w-px bg-foreground/60" style={{ left: pos(v.price.value) }} />
          <span className="absolute -top-5 -translate-x-1/2 whitespace-nowrap text-[11px] tabular-nums text-foreground" style={{ left: pos(v.price.value) }} data-testid="ff-price-label">Price {fmtPerShare(v.price.value)}</span>
          {v.fair_value != null && <>
            <div className="absolute -bottom-1 h-2.5 w-2.5 -translate-x-1/2 rotate-45 bg-primary" style={{ left: pos(v.fair_value) }} />
            <span className="absolute -bottom-6 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium tabular-nums text-primary" style={{ left: pos(v.fair_value) }} data-testid="ff-fair-label">Fair {fmtPerShare(v.fair_value)}</span>
          </>}
        </div>
      </div>
      <div className="mt-8 grid grid-cols-[minmax(0,9rem)_1fr] gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]" aria-label="Price axis">
        <span />
        <div className="relative h-5 border-t border-border" data-testid="ff-axis">
          {ticks.map((x) => Math.round(x * 100) / 100).map((x) => (
            <span key={x} className="absolute top-0 -translate-x-1/2 text-[11px] tabular-nums text-muted-foreground" style={{ left: pos(x) }}>
              <span className="mx-auto block h-1.5 w-px bg-border" />{fmtTick(x)}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-3 w-px bg-foreground/60" />Current price {fmtPerShare(v.price.value)}</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rotate-45 bg-primary" />Fair value {fmtPerShare(v.fair_value)}</span>
        <span>Bars span bear → bull; tick marks the base value.</span>
        {!t && <span>Analyst targets: {v.analyst.targets_reason ?? "not available on current data plan"}.</span>}
      </div>
    </Card>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw || 1)), n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export function ScenarioCone({ v }: { v: ValuationResult }) {
  if (!NAMES.every(n => v.scenarios?.[n])) return null;
  const p = v.price.value, b = v.scenarios.bear.value, m = v.scenarios.base.value, u = v.scenarios.bull.value;
  if (b == null || m == null || u == null) return null;
  const vals = [p, b, m, u], min = Math.min(...vals) * 0.97, max = Math.max(...vals) * 1.03;
  /** Vertical position as a percentage of the plot height (0 = top). */
  const y = (x: number) => (1 - (x - min) / (max - min)) * 100;
  const end = new Date(); end.setFullYear(end.getFullYear() + 1);
  const lines: [string, number, string][] = [["Bull", u, "stroke-success"], ["Base", m, "stroke-primary"], ["Bear", b, "stroke-destructive"]];
  // Labels keep at least GAP% apart so close scenarios stay readable; dots stay at the true values.
  const GAP = 11, labelY: number[] = [];
  lines.forEach(([, val], i) => { const want = y(val); labelY.push(i === 0 ? want : Math.max(want, labelY[i - 1] + GAP)); });
  return (
    <Card title="Where it could go" action={<span className="text-xs text-muted-foreground">Scenarios, not a prediction</span>}>
      <div className="relative h-56 sm:h-64">
        <div className="absolute inset-y-4 left-1 right-28 sm:right-32">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full overflow-visible" role="img" aria-label="12-month scenario cone from today's price to bear, base and bull values">
            <polygon points={`0,${y(p)} 100,${y(u)} 100,${y(b)}`} className="fill-primary/10" />
            <line x1={0} x2={100} y1={y(p)} y2={y(p)} className="stroke-muted-foreground/40" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            {lines.map(([l, val, cls]) => <line key={l} x1={0} y1={y(p)} x2={100} y2={y(val)} className={cls} strokeWidth={1.75} vectorEffect="non-scaling-stroke" />)}
          </svg>
          <span className="absolute -left-1 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-foreground" style={{ top: `${y(p)}%` }} />
          {lines.map(([l, val, cls], i) => (
            <span key={l}>
              <span className={cn("absolute left-full h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-background", cls.replace("stroke-", "border-"))} style={{ top: `${y(val)}%` }} />
              <span className="absolute left-full ml-3 -translate-y-1/2 whitespace-nowrap text-xs tabular-nums text-foreground sm:text-sm" style={{ top: `${labelY[i]}%` }}>{l} {fmtPerShare(val)}</span>
            </span>
          ))}
        </div>
        <span className="absolute bottom-0 left-1 text-xs text-muted-foreground">Today {fmtPerShare(p)}</span>
        <span className="absolute bottom-0 right-28 translate-x-1/2 text-xs text-muted-foreground sm:right-32">{end.toLocaleDateString("en-US", { month: "short", year: "numeric" })}</span>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Straight lines from today's price to each scenario's value in 12 months. Real prices won't follow these paths.</p>
    </Card>
  );
}
