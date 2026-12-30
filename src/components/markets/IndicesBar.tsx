import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import CountUp from "@/components/motion/CountUp";
import { startVisiblePolling } from '@/hooks/usePolling';

interface IndexQuote {
  key: string;
  label: string;
  proxy: string;
  c: number;
  d: number;
  dp: number;
}

/** Clean horizontal bar of headline index quotes — no card, no radius. */
const IndicesBar = () => {
  const [indices, setIndices] = useState<IndexQuote[]>([]);
  const [delayed, setDelayed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const { data, error } = await supabase.functions.invoke("finnhub", { body: { action: "indices" } });
        if (error) throw error;
        if (!cancelled && Array.isArray(data?.data) && data.data.length > 0) {
          setIndices(data.data as IndexQuote[]);
          setDelayed(false);
        } else if (!cancelled) {
          setDelayed(true);
        }
      } catch {
        if (!cancelled) setDelayed(true);
      }
    };

    const stopPolling = startVisiblePolling(load, 30000);
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, []);

  const placeholders = [
    { key: "SPX", label: "S&P 500" },
    { key: "NDX", label: "Nasdaq" },
    { key: "DJI", label: "Dow Jones" },
    { key: "VIX", label: "VIX" },
  ];

  const rows = indices.length > 0 ? indices : placeholders.map((p) => ({ ...p, proxy: "", c: 0, d: 0, dp: 0 }));

  return (
    <div className="mb-8 grid grid-cols-2 overflow-hidden rounded-md border border-border bg-card md:grid-cols-4">
      {rows.map((index, i) => {
        const positive = index.dp >= 0;
        const hasData = index.c > 0;
        return (
          <div key={index.key} className={cn("min-w-0 px-4 py-3", i % 2 === 1 && "border-l border-border", i >= 2 && "border-t border-border md:border-t-0", i === 2 && "md:border-l")}>
            <p className="truncate text-xs text-muted-foreground">
              {index.label}
              {index.proxy && <span className="ml-1.5">via {index.proxy}</span>}
              {delayed && hasData && <span className="ml-1.5">· delayed</span>}
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
              <span className="text-lg font-semibold tabular-nums text-foreground">
                <CountUp
                  value={hasData ? index.c : null}
                  format={(value) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                />
              </span>
              <span className={cn("text-[13px] tabular-nums", !hasData ? "text-muted-foreground" : positive ? "text-success" : "text-destructive")}>
                {hasData ? `${positive ? "+" : ""}${index.dp.toFixed(2)}%` : ""}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default IndicesBar;
