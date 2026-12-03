import { cn } from "@/lib/utils";

export interface HeatMapSector {
  symbol: string;
  name: string;
  /** Approximate S&P 500 market-cap weight, used for tile size. */
  weight: number;
  changePercent: number;
  hasPrice: boolean;
}

interface Props {
  sectors: HeatMapSector[];
  onSelect?: (symbol: string) => void;
}

/** Light tint by direction and size of move; text carries the value. */
const tileBackground = (changePercent: number, hasPrice: boolean) => {
  if (!hasPrice || Math.abs(changePercent) < 0.05) return "hsl(var(--card))";
  const alpha = 0.06 + Math.min(Math.abs(changePercent) / 2, 1) * 0.14;
  return changePercent >= 0 ? `hsl(var(--success) / ${alpha.toFixed(3)})` : `hsl(var(--destructive) / ${alpha.toFixed(3)})`;
};

const SectorHeatMap = ({ sectors, onSelect }: Props) => (
  <section className="mb-8">
    <h2 className="mb-3 text-foreground">Sector performance today</h2>
    <div className="flex flex-wrap gap-1">
      {sectors.map((sector) => {
        const positive = sector.changePercent >= 0;
        return (
          <button
            key={sector.symbol}
            type="button"
            onClick={() => onSelect?.(sector.symbol)}
            aria-label={`${sector.name} ${sector.hasPrice ? `${sector.changePercent.toFixed(2)} percent today` : "loading"}`}
            className="flex min-w-[96px] flex-col justify-between rounded-md border border-border p-2.5 text-left hover:border-primary"
            style={{ flexGrow: sector.weight, flexBasis: `${Math.max(sector.weight * 2.2, 9)}%`, minHeight: 64, background: tileBackground(sector.changePercent, sector.hasPrice) }}
          >
            <span className="font-mono text-[11px] text-muted-foreground">{sector.symbol}</span>
            <span className="text-[13px] font-medium leading-tight text-foreground">{sector.name}</span>
            <span className={cn("text-[13px] tabular-nums", !sector.hasPrice ? "text-muted-foreground" : positive ? "text-success" : "text-destructive")}>
              {sector.hasPrice ? `${positive ? "+" : ""}${sector.changePercent.toFixed(2)}%` : "—"}
            </span>
          </button>
        );
      })}
    </div>
  </section>
);

export default SectorHeatMap;
