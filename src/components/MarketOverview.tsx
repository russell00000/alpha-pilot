import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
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

  const table = (title: string, rows: MarketData[]) => (
    <div className="min-w-0 rounded-md border border-border bg-card">
      <p className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">{title}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead><tr className="border-b border-border text-xs text-muted-foreground">
            <th className="px-3 py-1.5 text-left font-medium">Symbol</th>
            <th className="px-3 py-1.5 text-right font-medium">Price</th>
            <th className="px-3 py-1.5 text-right font-medium">Change</th>
          </tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={3} className="px-3 py-3 text-muted-foreground">None today</td></tr>
            ) : rows.map((r) => (
              <tr key={r.symbol} onClick={() => navigate(`/stock/${r.symbol}`)} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/50">
                <td className="px-3 py-1.5"><span className="font-mono font-medium text-foreground">{r.symbol}</span><span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{r.name}</span></td>
                <td className="px-3 py-1.5 text-right tabular-nums">{r.price === "—" ? "—" : `$${r.price}`}</td>
                <td className={cn("px-3 py-1.5 text-right tabular-nums", r.changePercent >= 0 ? "text-success" : "text-destructive")}>{r.changePercent >= 0 ? "+" : ""}{r.changePercent.toFixed(2)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-foreground">Top movers</h2>
          {lastUpdated && <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">Updated {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        <Button variant="ghost" size="icon" aria-label="Refresh top movers" onClick={handleRefresh} disabled={isRefreshing || isLoading} className="h-8 w-8 text-muted-foreground">
          <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
        </Button>
      </div>
      {marketData.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">{table("Gainers", gainers)}{table("Losers", losers)}</div>
      ) : error ? (
        <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          <span>Data unavailable. Try again.</span>
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={isRefreshing}>Retry</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Loading top movers">
          {[0, 1].map((i) => <div key={i} className="h-48 animate-pulse rounded-md border border-border bg-muted/50" />)}
        </div>
      )}
    </div>
  );
};

export default MarketOverview;
