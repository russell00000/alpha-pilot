import { memo, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { startVisiblePolling } from "@/hooks/usePolling";

const STOCKS = ["AAPL", "MSFT", "GOOGL", "AMZN", "NVDA", "TSLA", "META"];
const CRYPTO = ["AVAX", "LINK", "DOGE"];
const ORDER = [...STOCKS, ...CRYPTO];
const POLL_MS = 15000;

interface Quote {
  symbol: string;
  c: number;
  dp: number;
}

const format = (value: number) =>
  value >= 1000 ? value.toLocaleString("en-US", { maximumFractionDigits: 2 }) : value < 1 ? value.toFixed(4) : value.toFixed(2);

/** Static markup — rendered once, mutated afterwards via direct DOM writes. */
const Row = () => (
  <div className="flex shrink-0 items-center">
    {ORDER.map((symbol) => (
      <span key={symbol} className="flex items-center whitespace-nowrap text-xs tabular-nums">
        <span className="font-mono font-medium text-foreground">{symbol}</span>
        <span className="ticker-price ml-1.5 text-foreground" data-price={symbol}>
          —
        </span>
        <span className="ml-1.5 text-muted-foreground" data-change={symbol}>
          ·
        </span>
        <span className="mx-3 text-border">|</span>
      </span>
    ))}
  </div>
);

/**
 * Thin static market row. The component mounts once and never
 * re-renders: prices live in a ref and are written straight into the DOM to avoid re-renders.
 */
const TickerBar = memo(
  () => {
    const rootRef = useRef<HTMLDivElement>(null);
    const priceRef = useRef<Record<string, number>>({});

    useEffect(() => {
      let alive = true;
      const timers: number[] = [];

      const paint = (quotes: Quote[]) => {
        const root = rootRef.current;
        if (!root) return;
        quotes.forEach((q) => {
          if (!q || typeof q.c !== "number") return;
          const prev = priceRef.current[q.symbol];
          priceRef.current[q.symbol] = q.c;
          const text = `$${format(q.c)}`;
          const dir = prev === undefined || prev === q.c ? null : q.c > prev ? "flash-up" : "flash-down";

          root.querySelectorAll<HTMLElement>(`[data-price="${q.symbol}"]`).forEach((el) => {
            el.textContent = text;
            if (!dir) return;
            el.classList.remove("flash-up", "flash-down");
            el.classList.add(dir);
            timers.push(window.setTimeout(() => el.classList.remove(dir), 500));
          });

          if (typeof q.dp === "number") {
            const up = q.dp >= 0;
            root.querySelectorAll<HTMLElement>(`[data-change="${q.symbol}"]`).forEach((el) => {
              el.textContent = `${up ? "▲" : "▼"}${Math.abs(q.dp).toFixed(2)}%`;
              el.classList.remove("text-muted-foreground", "text-success", "text-destructive");
              el.classList.add(up ? "text-success" : "text-destructive");
            });
          }
        });
      };

      const fetchAction = async (action: string, symbols: string[]): Promise<Quote[]> => {
        try {
          const { data } = await supabase.functions.invoke("finnhub", { body: { action, symbols } });
          return Array.isArray(data?.data) ? (data.data as Quote[]) : [];
        } catch {
          return [];
        }
      };

      const tick = async () => {
        const [stocks, crypto] = await Promise.all([fetchAction("quotes", STOCKS), fetchAction("crypto", CRYPTO)]);
        if (!alive) return;
        paint([...stocks, ...crypto]);
      };

      /* Visibility-aware: paused in a hidden tab, de-duplicated against an
         in-flight call, refreshed on return and on reconnect. */
      const stopPolling = startVisiblePolling(tick, POLL_MS);
      return () => {
        alive = false;
        stopPolling();
        timers.forEach(window.clearTimeout);
      };
    }, []);

    return (
      <div ref={rootRef} className="overflow-x-auto border-b border-white/[0.06] bg-black/55 py-1.5 [scrollbar-width:none]">
        <div className="container px-4 md:px-6">
          <Row />
        </div>
      </div>
    );
  },
  () => true,
);

TickerBar.displayName = "TickerBar";

export default TickerBar;
