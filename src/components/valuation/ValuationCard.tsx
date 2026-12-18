import CountUp from "@/components/motion/CountUp";
import { fmtPct, fmtPerShare, fmtSignedPct } from "@/lib/format";
import type { ValuationResult } from "@/lib/valuation";
import { cn } from "@/lib/utils";
import { Card, Chip, SHADES, tone } from "./parts";

type Tone = "positive" | "negative" | "neutral" | "warning";
const verdictTone = (l: string): Tone => (l === "Undervalued" ? "positive" : l === "Overvalued" ? "negative" : "neutral");
const levelTone = (l: string | null): Tone => (l === "High" ? "positive" : l === "Low" ? "negative" : "warning");
const riskTone = (l: string | null): Tone => (l === "Low" ? "positive" : l === "High" ? "negative" : "warning");

export default function ValuationCard({ v }: { v: ValuationResult }) {
  const used = v.methods.filter((m) => m.status === "used" && m.weight > 0);
  return (
    <Card title="Our valuation" action={<span className="text-xs text-muted-foreground">As of {new Date(v.as_of).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>}>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Fair value per share</p>
          <p className="hero-number mt-1 text-4xl font-semibold tabular-nums sm:text-5xl" data-testid="fair-value">
            <CountUp value={v.fair_value} format={fmtPerShare} />
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            <span className={cn("font-semibold tabular-nums", tone(v.upside))} data-testid="upside">{fmtSignedPct(v.upside)}</span>{" "}
            {v.upside != null && (v.upside >= 0 ? "upside" : "downside")} vs current price {fmtPerShare(v.price.value)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Chip tone={verdictTone(v.verdict.label)}><span data-testid="verdict">{v.verdict.label}</span></Chip>
          <Chip tone={levelTone(v.confidence.level)} tip={<ul className="list-disc space-y-1 pl-4">{v.confidence.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}>
            {v.confidence.level} confidence
          </Chip>
          {v.risk.label && (
            <Chip tone={riskTone(v.risk.label)} tip={<ul className="list-disc space-y-1 pl-4">{v.risk.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}>
              {v.risk.label} risk
            </Chip>
          )}
        </div>
      </div>

      {v.news_trigger_at && <p className="mt-3 text-xs text-muted-foreground">
        Rechecked after company news on {new Date(v.news_trigger_at).toLocaleString()}. Reported financials may still lag the announcement.
      </p>}
      {used.length > 0 && (
        <div className="mt-6">
          <p className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">How the blend is built</p>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-secondary" role="img" aria-label="Method weights">
            {used.map((m, i) => <div key={m.id} className={cn("h-full border-r border-background last:border-r-0", SHADES[i % SHADES.length])} style={{ width: `${m.weight * 100}%` }} />)}
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {used.map((m, i) => (
              <li key={m.id} className="flex items-center gap-2 text-sm">
                <span className={cn("h-2.5 w-2.5 shrink-0 rounded-sm", SHADES[i % SHADES.length])} />
                <span className="min-w-0 truncate text-muted-foreground" title={m.label}>{m.label}</span>
                <span className="ml-auto whitespace-nowrap tabular-nums text-foreground">{fmtPct(m.weight, 0)} · {fmtPerShare(m.value_per_share)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
