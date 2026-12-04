import type { BetaDetail } from "@/lib/valuation";
import { cn } from "@/lib/utils";

const f = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(2));

/** Raw, Blume-adjusted and bottom-up betas with which one the engine used and why. */
export function BetaBuild({ b, className }: { b: BetaDetail; className?: string }) {
  const rows: [string, string, boolean, string][] = [
    ["Raw", b.raw ? `${f(b.raw.beta)} (SE ${f(b.raw.standard_error)}, ${b.raw.observations} months)` : "—", false, b.raw_source],
    ["Blume-adjusted", f(b.adjusted), b.used === "blume_adjusted", b.rules.blume],
    ["Bottom-up", b.bottom_up ? f(b.bottom_up.value) : "unavailable", b.used === "bottom_up",
      b.bottom_up ? `Median unlevered peer beta ${f(b.bottom_up.median_unlevered)}, relevered at company market D/E ${(b.bottom_up.company_debt_to_equity * 100).toFixed(1)}% and ${(b.bottom_up.tax_rate * 100).toFixed(0)}% tax` : b.bottom_up_unavailable_reason ?? ""],
  ];
  return (
    <div className={cn("space-y-1 text-xs", className)} data-testid="beta-build">
      {rows.map(([l, v, used, note]) => (
        <div key={l} className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className={used ? "font-medium text-foreground" : "text-muted-foreground"}>{l} beta{used && <span className="ml-1 text-primary">· used</span>}</span>
          <span className="tabular-nums text-foreground">{v}</span>
          <span className="w-full text-muted-foreground">{note}</span>
        </div>
      ))}
      <p className="pt-1 text-muted-foreground">{b.reason}</p>
      {b.bottom_up && <p className="text-muted-foreground">Peers: {b.bottom_up.peers.map(p => `${p.ticker} ${f(p.levered_beta)}→${f(p.unlevered_beta)}`).join(", ")} (levered → unlevered).</p>}
    </div>
  );
}
