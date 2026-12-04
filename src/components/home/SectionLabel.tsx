import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

/** Shared homepage section header: mono eyebrow, title, optional "updated" time and refresh button. */
export function SectionLabel({ eyebrow, title, updated, onRefresh, refreshing, refreshLabel, aside }: {
  eyebrow: string; title: string; updated?: Date | null; onRefresh?: () => void; refreshing?: boolean; refreshLabel?: string; aside?: ReactNode;
}) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        <p className="r-mono text-[12px] uppercase">{eyebrow}</p>
        <h2 className="mt-1.5 text-[1.625rem] font-semibold leading-tight tracking-[-0.02em] text-foreground">{title}</h2>
      </div>
      <div className="flex items-center gap-3">
        {aside}
        {updated && <span className="r-mono hidden text-[12px] tabular-nums sm:inline">Updated {updated.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>}
        {onRefresh && (
          <button type="button" onClick={onRefresh} disabled={refreshing} aria-label={refreshLabel ?? "Refresh"}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground disabled:opacity-50">
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
          </button>
        )}
      </div>
    </div>
  );
}

/** Calm empty/error state inside a widget. */
export function Unavailable({ label, onRetry }: { label: string; onRetry?: () => void }) {
  return (
    <div className="r-widget flex items-center justify-between gap-4 px-6 py-5">
      <span className="r-body text-sm">{label}</span>
      {onRetry && <button type="button" onClick={onRetry} className="r-mono rounded-full border border-white/10 px-4 py-1.5 text-[12px] transition-colors hover:border-white/25 hover:text-foreground">Retry</button>}
    </div>
  );
}
