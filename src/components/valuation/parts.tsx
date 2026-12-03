import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function InfoTip({ children, label = "How this is calculated" }: { children: ReactNode; label?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-primary">
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs leading-relaxed">{children}</TooltipContent>
    </Tooltip>
  );
}

export function Chip({ children, tone = "neutral", tip }: { children: ReactNode; tone?: "positive" | "negative" | "neutral" | "warning" | "accent"; tip?: ReactNode }) {
  const chip = (
    <span className={cn("inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium",
      tone === "positive" && "border-success/30 bg-success/10 text-success",
      tone === "negative" && "border-destructive/30 bg-destructive/10 text-destructive",
      tone === "warning" && "border-warning/30 bg-warning/10 text-warning",
      tone === "accent" && "border-primary/30 bg-primary/10 text-primary",
      tone === "neutral" && "border-border bg-secondary/60 text-foreground")}>
      {children}
    </span>
  );
  if (!tip) return chip;
  return (
    <Tooltip>
      <TooltipTrigger asChild><button type="button" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{chip}</button></TooltipTrigger>
      <TooltipContent className="max-w-xs text-xs leading-relaxed">{tip}</TooltipContent>
    </Tooltip>
  );
}

export function Card({ children, className, title, action }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cn("glass-card p-5 sm:p-6", className)}>
      {title && <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-foreground">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

export const tone = (v: number | null | undefined) => (v == null ? "text-foreground" : v > 0 ? "text-success" : v < 0 ? "text-destructive" : "text-foreground");
/** Segment shades for the blend bar and football field: one accent family, varied opacity. */
export const SHADES = ["bg-primary", "bg-primary/70", "bg-primary/45", "bg-primary/25", "bg-muted-foreground/40"];
