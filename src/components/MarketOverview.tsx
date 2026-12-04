import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { SectionLabel, Unavailable } from "@/components/home/SectionLabel";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface MarketData {
  symbol: string;
  name: string;
  price: string;
  change: number;
  changePercent: number;
  volume: string;
  sparkline?: number[];
  type: "stock" | "crypto" | "etf";
}

const MarketOverview = () => {
  const navigate = useNavigate();
  const [marketData, setMarketData] = useState<MarketData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const { toast } = useToast();

  const fetchMarketData = useCallback(async (showToast = false) => {
    try {
      setError(null);
      const { data, error: fetchError } = await supabase.functions.invoke("market-data", {
        body: { type: "all" },
      });

      if (fetchError) throw new Error(fetchError.message);
      if (data?.error) throw new Error(data.error);

      if (data?.data && Array.isArray(data.data)) {
        setMarketData(data.data);
        setLastUpdated(new Date());
        if (showToast) {
          toast({ title: "Data refreshed", description: "Market data has been updated" });
        }
      }
    } catch (err) {
      console.warn("Market data unavailable:", err);
      setError(err instanceof Error ? err.message : "Failed to fetch market data");
      if (showToast) {
        toast({ title: "Error", description: "Failed to refresh market data", variant: "destructive" });
      }
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchMarketData();
    const interval = setInterval(() => fetchMarketData(), 60000);
    return () => clearInterval(interval);
  }, [fetchMarketData]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchMarketData(true);
    setIsRefreshing(false);
  };

  const sorted = [...marketData].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sorted.filter((r) => r.changePercent >= 0).slice(0, 5);
  const losers = sorted.filter((r) => r.changePercent < 0).reverse().slice(0, 5);

  const table = (title: string, rows: MarketData[], tone: "up" | "down") => (
    <div className="r-widget min-w-0">
      <div className="flex items-center gap-2 px-5 pb-2 pt-4">
        <span aria-hidden className={cn("h-1.5 w-1.5", tone === "up" ? "bg-success" : "bg-destructive")} />
        <p className="r-mono text-[12px] uppercase">{title}</p>
      </div>
      <table className="w-full text-sm">
        <thead><tr className="r-mono text-[11px] uppercase">
          <th className="px-5 py-2 text-left font-normal">Symbol</th>
          <th className="w-32 px-5 py-2 text-right font-normal">Price</th>
          <th className="w-28 px-5 py-2 text-right font-normal">Change</th>
        </tr></thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={3} className="r-body px-5 py-4 text-sm">None today</td></tr>
          ) : rows.map((r) => (
            <tr key={r.symbol} onClick={() => navigate(`/stock/${r.symbol}`)} className="cursor-pointer border-t border-white/[0.05] transition-colors hover:bg-white/[0.03]">
              <td className="max-w-0 px-5 py-2.5"><div className="flex items-baseline gap-2.5 truncate"><span className="r-mono-ink text-[13px]">{r.symbol}</span><span className="hidden truncate text-[13px] text-muted-foreground sm:inline">{r.name}</span></div></td>
              <td className="r-mono-ink whitespace-nowrap px-5 py-2.5 text-right text-[13px] tabular-nums">{r.price === "—" ? "—" : `$${r.price}`}</td>
              <td className={cn("r-mono-ink whitespace-nowrap px-5 py-2.5 text-right text-[13px] tabular-nums", r.changePercent >= 0 ? "!text-success" : "!text-destructive")}>{r.changePercent >= 0 ? "+" : ""}{r.changePercent.toFixed(2)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="h-2" />
    </div>
  );

  return (
    <div>
      <SectionLabel eyebrow="Markets · today" title="Top movers" updated={lastUpdated} onRefresh={handleRefresh} refreshing={isRefreshing || isLoading} refreshLabel="Refresh top movers" />
      {marketData.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-1">{table("Gainers", gainers, "up")}{table("Losers", losers, "down")}</div>
      ) : error ? (
        <Unavailable label="Market data is unavailable right now." onRetry={handleRefresh} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-1" aria-label="Loading top movers">
          {[0, 1].map((i) => <div key={i} className="r-widget h-64 animate-pulse" />)}
        </div>
      )}
    </div>
  );
};

export default MarketOverview;
