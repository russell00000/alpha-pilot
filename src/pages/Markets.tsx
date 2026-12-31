import { Badge, DisplayTitle } from "@/components/relay/kit";
import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RefreshCw, TrendingUp, TrendingDown, Search, X, Loader2, Globe, BarChart3, Briefcase, PieChart, Layers, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import SparklineChart from "@/components/SparklineChart";
import Header from "@/components/Header";
import { useToast } from "@/hooks/use-toast";
import { top100Stocks, topETFs, topMutualFunds } from "@/data/top-stocks";
import { SearchSuggestions } from "@/components/SearchSuggestions";
import { useSymbolSearch } from "@/hooks/useSymbolSearch";
import IndicesBar from "@/components/markets/IndicesBar";
import { Unavailable } from "@/components/home/SectionLabel";
import SectorHeatMap from "@/components/markets/SectorHeatMap";
import { useFinnhubQuotes } from "@/hooks/useFinnhubQuotes";
import { useMarketClock } from "@/hooks/useMarketClock";
import { useWatchlist } from "@/hooks/useWatchlist";
import Reveal from "@/components/motion/Reveal";
import { useMarketVerdicts } from "@/hooks/useMarketVerdicts";
import { fmtSignedPct } from "@/lib/format";
import usePolling from '@/hooks/usePolling';

const prefetchStockPage = () => { void import("@/pages/Stock"); };

interface MarketData {
  symbol: string;
  name: string;
  price: string;
  change: number;
  changePercent: number;
  volume: string;
  sparkline?: number[];
  type: "stock" | "crypto" | "etf" | "mutual_fund";
  /** Live Finnhub extras */
  dayHigh?: number | null;
  dayLow?: number | null;
  marketCap?: number | null;
  volumeShares?: number | null;
  /** Direction of the latest tick, used for the 600ms price flash. */
  tick?: "up" | "down" | "flat";
  /** True when the newest poll failed and we're showing the last known price. */
  delayed?: boolean;
}

const compact = (value?: number | null) => {
  if (!value || !Number.isFinite(value)) return "—";
  const units = [
    { limit: 1e12, suffix: "T" },
    { limit: 1e9, suffix: "B" },
    { limit: 1e6, suffix: "M" },
    { limit: 1e3, suffix: "K" },
  ];
  const unit = units.find((u) => Math.abs(value) >= u.limit);
  return unit ? `${(value / unit.limit).toFixed(2)}${unit.suffix}` : value.toFixed(2);
};

const formatPrice = (value: number) =>
  value >= 1000
    ? value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : value < 1
      ? value.toFixed(4)
      : value.toFixed(2);

const safeNumber = (value: unknown, fallback = 0) => {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const normalizeMarketData = (item: any, fallback?: Partial<MarketData>): MarketData => {
  const symbol = String(item?.symbol || fallback?.symbol || "").toUpperCase();
  const type = (item?.type || fallback?.type || "stock") as MarketData["type"];

  return {
    symbol,
    name: String(item?.name || fallback?.name || symbol || "Unknown"),
    price: item?.price === undefined || item?.price === null || item?.price === "" ? fallback?.price || "—" : String(item.price),
    change: safeNumber(item?.change, fallback?.change || 0),
    changePercent: safeNumber(item?.changePercent, fallback?.changePercent || 0),
    volume: String(item?.volume || fallback?.volume || "—"),
    sparkline: Array.isArray(item?.sparkline)
      ? item.sparkline.map((point: unknown) => safeNumber(point)).filter(Number.isFinite)
      : fallback?.sparkline,
    type,
  };
};

const tabs = [
  { id: "all", label: "All", icon: Globe, description: "Everything we track" },
  { id: "stocks", label: "Stocks", icon: BarChart3, description: "US equities" },
  { id: "etf", label: "ETFs", icon: PieChart, description: "Exchange-traded funds" },
  { id: "crypto", label: "Crypto", icon: Globe, description: "Digital assets" },
  { id: "mutual_fund", label: "Mutual Funds", icon: Briefcase, description: "Managed portfolios" },
  { id: "sectors", label: "Sectors", icon: Layers, description: "S&P 500 sector moves" },
];

// Crypto tickers priced through the Finnhub proxy (with CoinGecko fallback).
const cryptoUniverse = [
  { symbol: "BTC", name: "Bitcoin" },
  { symbol: "ETH", name: "Ethereum" },
  { symbol: "SOL", name: "Solana" },
  { symbol: "XRP", name: "XRP" },
  { symbol: "ADA", name: "Cardano" },
  { symbol: "AVAX", name: "Avalanche" },
  { symbol: "LINK", name: "Chainlink" },
  { symbol: "DOGE", name: "Dogecoin" },
];

// SPDR sector ETFs used as proxies for how each S&P 500 sector is moving today.
const sectorProxies: Array<{ symbol: string; name: string; description: string; weight: number }> = [
  { symbol: "XLK", name: "Technology", description: "Software, semis, hardware" , weight: 33 },
  { symbol: "XLV", name: "Health Care", description: "Pharma, biotech, devices" , weight: 9 },
  { symbol: "XLF", name: "Financials", description: "Banks, insurance, capital markets" , weight: 13 },
  { symbol: "XLY", name: "Consumer Discretionary", description: "Retail, autos, leisure" , weight: 11 },
  { symbol: "XLP", name: "Consumer Staples", description: "Food, beverage, household" , weight: 5 },
  { symbol: "XLI", name: "Industrials", description: "Aerospace, machinery, transport" , weight: 8 },
  { symbol: "XLE", name: "Energy", description: "Oil, gas, services" , weight: 3 },
  { symbol: "XLU", name: "Utilities", description: "Electric, water, gas utilities" , weight: 2.5 },
  { symbol: "XLB", name: "Materials", description: "Chemicals, metals, mining" , weight: 2 },
  { symbol: "XLRE", name: "Real Estate", description: "REITs & real estate services" , weight: 2 },
  { symbol: "XLC", name: "Communication Services", description: "Media, telecom, internet" , weight: 10 },
];

const popularSearches = [
  { symbol: "AAPL", name: "Apple" },
  { symbol: "TSLA", name: "Tesla" },
  { symbol: "GOOGL", name: "Google" },
  { symbol: "AMZN", name: "Amazon" },
  { symbol: "NVDA", name: "NVIDIA" },
  { symbol: "META", name: "Meta" },
];

const Markets = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Remember the last viewed tab so the page picks up where you left off.
  const [activeTab, setActiveTabState] = useState(() => {
    try { return localStorage.getItem("vantage:markets-tab") || "stocks"; } catch { return "stocks"; }
  });
  const setActiveTab = useCallback((tab: string) => {
    setActiveTabState(tab);
    try { localStorage.setItem("vantage:markets-tab", tab); } catch { /* ignore */ }
  }, []);
  const { entries: watchlist, toggle: toggleWatch, isWatched } = useWatchlist();
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [liveData, setLiveData] = useState<MarketData[]>([]);
  const [isLoading, setIsLoading] = useState(false); // Start false - show content immediately
  const [loadFailed, setLoadFailed] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MarketData[]>([]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  // Debounced mirror of the search box (200ms) so suggestion work never runs per keystroke.
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(searchQuery), 200);
    return () => clearTimeout(id);
  }, [searchQuery]);
  const [loadingSymbol, setLoadingSymbol] = useState<string | null>(null);
  const [visibleRows, setVisibleRows] = useState(30);
  const { toast } = useToast();
  const { clock, isOpen: isMarketOpen } = useMarketClock();

  // Map to store fetched prices
  const [priceCache, setPriceCache] = useState<Record<string, MarketData>>({});
  const priceCacheRef = useRef<Record<string, MarketData>>({});

  const mergePriceCache = useCallback((cache: Record<string, MarketData>) => {
    setPriceCache(prev => {
      const next = { ...prev, ...cache };
      priceCacheRef.current = next;
      return next;
    });
  }, []);

  // Batch fetch prices for multiple symbols
  const batchFetchPrices = useCallback(async (symbols: string[]) => {
    const uncached = symbols.filter(s => !priceCacheRef.current[s]);
    if (uncached.length === 0) return;

    try {
      const { data, error } = await supabase.functions.invoke("market-data", {
        body: { symbols: uncached },
      });

      if (!error && Array.isArray(data?.data)) {
        const cache: Record<string, MarketData> = {};
        data.data.forEach((item: any) => {
          const normalized = normalizeMarketData(item);
          if (normalized.symbol) cache[normalized.symbol] = normalized;
        });
        mergePriceCache(cache);
      }
    } catch (err) {
      console.error("Error batch fetching:", err);
    }
  }, [mergePriceCache]);

  const fetchMarketData = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke("market-data", {
        body: { type: "all" },
      });

      if (error) throw error;

      if (data?.data && Array.isArray(data.data)) {
        const normalizedData = data.data.map((item: any) => normalizeMarketData(item)).filter((item) => item.symbol);
        setLiveData(normalizedData);
        setLastUpdated(new Date());
        
        // Cache all returned prices immediately
        const cache: Record<string, MarketData> = {};
        normalizedData.forEach((item) => {
          cache[item.symbol] = item;
        });
        mergePriceCache(cache);
        setLoadFailed(false);
        setIsLoading(false);
      }
    } catch (err) {
      // Without this the page is indistinguishable from a quiet market: every
      // figure renders as an em dash and nothing says the fetch never landed.
      console.error("Error fetching market data:", err);
      setLoadFailed(true);
      setIsLoading(false);
    }
  }, [mergePriceCache]);

  // Background refresh, paused while the tab is hidden; never blocks the UI.
  usePolling(fetchMarketData, 60000);

  // Only load additional prices if not already loaded from "type: all"
  useEffect(() => {
    let isCancelled = false;
    
    const loadAdditionalPrices = async () => {
      let allSymbols: string[] = [];
      
      if (activeTab === "stocks") {
        // Only load stocks not already in cache (first 30 already loaded by "type:all")
        allSymbols = top100Stocks.map(s => s.symbol);
      } else if (activeTab === "etf") {
        allSymbols = topETFs.map(e => e.symbol);
      } else if (activeTab === "mutual_fund") {
        allSymbols = topMutualFunds.map(m => m.symbol);
      } else if (activeTab === "sectors") {
        allSymbols = sectorProxies.map(s => s.symbol);
      }
      
      if (allSymbols.length === 0) return;
      
      // Filter out already cached symbols
      const uncached = allSymbols.filter(s => !priceCacheRef.current[s]);
      if (uncached.length === 0) return;
      
      // The edge function now uses Yahoo's crumbed v7 bulk quote endpoint
      // (one HTTP call, ~100+ symbols). Push bigger batches so a whole tab
      // typically resolves in a single request.
      const batchSize = 120;
      const batches: string[][] = [];
      for (let i = 0; i < uncached.length; i += batchSize) {
        batches.push(uncached.slice(i, i + batchSize));
      }
      const CONCURRENCY = 2;
      for (let i = 0; i < batches.length; i += CONCURRENCY) {
        if (isCancelled) break;
        await Promise.all(batches.slice(i, i + CONCURRENCY).map(batchFetchPrices));
      }
    };
    
    const timer = setTimeout(loadAdditionalPrices, 500);
    
    return () => { 
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, batchFetchPrices]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([fetchMarketData(), refreshLive()]);
    setIsRefreshing(false);
    toast({
      title: "Data refreshed",
      description: "Market data has been updated",
    });
  };

  const handleSearch = async (query?: string) => {
    const searchTerm = query || searchQuery;
    if (!searchTerm.trim()) {
      setSearchResults([]);
      return;
    }

    setShowSuggestions(false);
    setIsSearching(true);
    try {
      const { data, error } = await supabase.functions.invoke("market-data", {
        body: { search: searchTerm.trim().toUpperCase() },
      });

      if (error) throw error;

      if (data?.data && Array.isArray(data.data)) {
        const normalizedResults = data.data.map((item: any) => normalizeMarketData(item)).filter((item) => item.symbol);
        setSearchResults(normalizedResults);
        // Cache results
        const cache: Record<string, MarketData> = {};
        normalizedResults.forEach((item) => {
          cache[item.symbol] = item;
        });
        mergePriceCache(cache);
        
        if (data.data.length === 0) {
          toast({
            title: "No results",
            description: `No assets found matching "${searchTerm}". Try a different symbol.`,
          });
        }
      }
    } catch (err) {
      console.error("Search error:", err);
      toast({
        title: "Search error",
        description: "Unable to search. Please try again in a moment.",
        variant: "destructive",
      });
    } finally {
      setIsSearching(false);
    }
  };

  const fetchSingleStock = async (symbol: string) => {
    if (priceCache[symbol]) return; // Already have data
    
    setLoadingSymbol(symbol);
    try {
      const { data, error } = await supabase.functions.invoke("market-data", {
        body: { search: symbol },
      });

      if (!error && data?.data?.[0]) {
        const normalized = normalizeMarketData(data.data[0], { symbol });
        mergePriceCache({ [normalized.symbol]: normalized });
      }
    } catch (err) {
      console.error("Error fetching stock:", err);
    } finally {
      setLoadingSymbol(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!showSuggestions || mergedSuggestions.length === 0) return;
      e.preventDefault();
      setActiveSuggestion((prev) => {
        const next = e.key === "ArrowDown" ? prev + 1 : prev - 1;
        if (next < 0) return mergedSuggestions.length - 1;
        return next % mergedSuggestions.length;
      });
      return;
    }
    if (e.key === "Enter") {
      if (showSuggestions && activeSuggestion >= 0 && mergedSuggestions[activeSuggestion]) {
        handleQuickSearch(mergedSuggestions[activeSuggestion].symbol);
        setActiveSuggestion(-1);
        return;
      }
      submitSearch();
    }
    if (e.key === "Escape") {
      setShowSuggestions(false);
      setActiveSuggestion(-1);
    }
  };

  // Press "/" anywhere on the page to jump straight to the search box.
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  const clearSearch = () => {
    setSearchQuery("");
    setSearchResults([]);
    setShowSuggestions(false);
  };

  // Picking a security always opens its stock page (price + our valuation).
  const handleQuickSearch = (symbol: string) => {
    navigate(`/stock/${encodeURIComponent(symbol.toUpperCase())}`);
  };

  // Homepage searches that are not exact local symbols hand off to the existing Markets search.
  useEffect(() => {
    const initialSearch = searchParams.get("search")?.trim();
    if (!initialSearch) return;
    setSearchQuery(initialSearch);
    void handleSearch(initialSearch);
    // This handoff runs once when arriving from the homepage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Generate realistic sparkline data with pronounced daily movement
  const generateSparkline = (symbol: string, changePercent: number): number[] => {
    const points = 78; // Mimics ~5 min intervals in a trading day
    const sparkline: number[] = [];
    
    // Use symbol to generate a consistent seed
    let seed = symbol.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const pseudoRandom = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    
    const startValue = 100;
    const endValue = startValue * (1 + changePercent / 100);
    
    // Base volatility scales with the magnitude of change
    const baseVolatility = Math.max(0.3, Math.abs(changePercent) * 0.15);
    
    // Create distinct intraday phases (pre-market momentum, mid-day chop, power hour)
    const phases = [
      { start: 0, end: 0.15, volatility: baseVolatility * 1.8, trend: pseudoRandom() - 0.4 },
      { start: 0.15, end: 0.4, volatility: baseVolatility * 0.8, trend: pseudoRandom() - 0.5 },
      { start: 0.4, end: 0.6, volatility: baseVolatility * 0.6, trend: 0 },
      { start: 0.6, end: 0.85, volatility: baseVolatility * 1.0, trend: pseudoRandom() - 0.5 },
      { start: 0.85, end: 1, volatility: baseVolatility * 1.5, trend: (endValue - startValue) / startValue * 2 },
    ];
    
    let currentValue = startValue;
    let momentum = 0;
    let prevDirection = 0;
    
    for (let i = 0; i < points; i++) {
      const progress = i / (points - 1);
      
      // Find current phase
      const phase = phases.find(p => progress >= p.start && progress < p.end) || phases[phases.length - 1];
      
      // Add occasional sharp moves (news events, volume spikes)
      const isSharpMove = pseudoRandom() > 0.92;
      const sharpMultiplier = isSharpMove ? (2 + pseudoRandom() * 2) : 1;
      
      // Random walk with varying intensity
      const randomDirection = pseudoRandom() - 0.5;
      
      // Add some continuation bias (trends tend to continue briefly)
      const continuationBias = prevDirection * 0.3;
      
      const volatilityNow = phase.volatility * sharpMultiplier;
      const move = (randomDirection + continuationBias + phase.trend * 0.1) * volatilityNow;
      
      // Momentum smoothing
      momentum = momentum * 0.4 + move * 0.6;
      
      // Mean reversion towards end value (stronger near the end)
      const meanReversion = (endValue - currentValue) * progress * 0.08;
      
      currentValue += momentum + meanReversion;
      prevDirection = move > 0 ? 1 : -1;
      
      // Keep within reasonable intraday bounds
      const maxSwing = startValue * 0.08;
      currentValue = Math.max(currentValue, Math.min(startValue, endValue) - maxSwing);
      currentValue = Math.min(currentValue, Math.max(startValue, endValue) + maxSwing);
      
      sparkline.push(parseFloat(currentValue.toFixed(2)));
    }
    
    // Ensure last point matches the actual change
    sparkline[sparkline.length - 1] = endValue;
    
    return sparkline;
  };

  // Add sparkline to item if missing
  const ensureSparkline = (item: MarketData): MarketData => {
    const normalized = normalizeMarketData(item);
    if (normalized.sparkline && normalized.sparkline.length > 0) return normalized;
    return {
      ...normalized,
      sparkline: generateSparkline(normalized.symbol, normalized.changePercent || 0),
    };
  };

  // Combine static data with live prices
  const getDisplayData = () => {
    if (searchResults.length > 0) return searchResults.map(ensureSparkline);

    const fromList = (
      list: Array<{ symbol: string; name: string }>,
      type: MarketData["type"],
    ) =>
      list.map((entry) => {
        const cached = priceCache[entry.symbol];
        return ensureSparkline(
          cached || {
            symbol: entry.symbol,
            name: entry.name,
            price: "—",
            change: 0,
            changePercent: 0,
            volume: "—",
            type,
          },
        );
      });

    switch (activeTab) {
      case "all":
        return [
          ...fromList(top100Stocks.slice(0, 40), "stock"),
          ...fromList(topETFs.slice(0, 15), "etf"),
          ...fromList(cryptoUniverse, "crypto"),
          ...fromList(topMutualFunds.slice(0, 10), "mutual_fund"),
        ];
      case "crypto":
        return fromList(cryptoUniverse, "crypto");
      case "stocks":
        return top100Stocks.map(stock => {
          const cached = priceCache[stock.symbol];
          const item = cached || {
            symbol: stock.symbol,
            name: stock.name,
            price: "—",
            change: 0,
            changePercent: 0,
            volume: "—",
            type: "stock" as const,
          };
          return ensureSparkline(item);
        });
      case "etf":
        return topETFs.map(etf => {
          const cached = priceCache[etf.symbol];
          const item = cached || {
            symbol: etf.symbol,
            name: etf.name,
            price: "—",
            change: 0,
            changePercent: 0,
            volume: "—",
            type: "etf" as const,
          };
          return ensureSparkline(item);
        });
      case "mutual_fund":
        return topMutualFunds.map(fund => {
          const cached = priceCache[fund.symbol];
          const item = cached || {
            symbol: fund.symbol,
            name: fund.name,
            price: "—",
            change: 0,
            changePercent: 0,
            volume: "—",
            type: "mutual_fund" as const,
          };
          return ensureSparkline(item);
        });
      default:
        return top100Stocks.map(stock => {
          const cached = priceCache[stock.symbol];
          const item = cached || {
            symbol: stock.symbol,
            name: stock.name,
            price: "—",
            change: 0,
            changePercent: 0,
            volume: "—",
            type: "stock" as const,
          };
          return ensureSparkline(item);
        });
    }
  };

  const baseDisplayData = getDisplayData();

  // Symbols currently on screen (plus the sector proxies powering the heat map).
  const visibleSlice = baseDisplayData.slice(0, visibleRows);
  const liveEquitySymbols = Array.from(
    new Set([
      ...visibleSlice.filter((item) => item.type !== "crypto").map((item) => item.symbol),
      ...sectorProxies.map((sector) => sector.symbol),
    ]),
  ).slice(0, 55);
  const liveCryptoSymbols = Array.from(
    new Set(visibleSlice.filter((item) => item.type === "crypto").map((item) => item.symbol)),
  );

  const {
    quotes: liveQuotes,
    isFetching: isLiveFetching,
    lastUpdated: liveUpdated,
    isDelayed,
    refresh: refreshLive,
  } = useFinnhubQuotes({
    symbols: liveEquitySymbols,
    cryptoSymbols: liveCryptoSymbols,
    intervalMs: 15000,
  });

  // Market Cap / Volume come from Finnhub fundamentals (cached for hours).
  const [fundamentals, setFundamentals] = useState<Record<string, { marketCap: number | null; volume: number | null }>>({});
  const fundamentalsRef = useRef<Record<string, { marketCap: number | null; volume: number | null }>>({});
  const equityKey = liveEquitySymbols.join(",");

  useEffect(() => {
    const wanted = equityKey ? equityKey.split(",").filter((s) => !fundamentalsRef.current[s]) : [];
    if (wanted.length === 0) return;
    let cancelled = false;

    (async () => {
      try {
        const { data } = await supabase.functions.invoke("finnhub", {
          body: { action: "metrics", symbols: wanted.slice(0, 40) },
        });
        if (cancelled || !Array.isArray(data?.data)) return;
        const next = { ...fundamentalsRef.current };
        data.data.forEach((row: any) => {
          if (row?.symbol) next[row.symbol] = { marketCap: row.marketCap ?? null, volume: row.volume ?? null };
        });
        fundamentalsRef.current = next;
        setFundamentals(next);
      } catch (err) {
        console.error("metrics fetch failed", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [equityKey]);

  const withLiveQuote = (item: MarketData): MarketData => {
    const quote = liveQuotes[item.symbol];
    const meta = fundamentals[item.symbol];
    if (!quote) {
      return { ...item, marketCap: meta?.marketCap ?? null, volumeShares: meta?.volume ?? null };
    }
    return {
      ...item,
      price: formatPrice(quote.c),
      change: quote.d,
      changePercent: quote.dp,
      dayHigh: quote.h ?? null,
      dayLow: quote.l ?? null,
      delayed: quote.delayed,
      tick: quote.tick,
      marketCap: meta?.marketCap ?? null,
      volumeShares: meta?.volume ?? null,
      sparkline: item.sparkline,
    };
  };

  const displayData = baseDisplayData.map(withLiveQuote);
  const visibleDisplayData = displayData.slice(0, visibleRows);

  useEffect(() => {
    setVisibleRows(30);
  }, [activeTab, searchQuery, searchResults.length]);

  // Filter suggestions from all available assets including cryptos
  const cryptoAssets = [
    { symbol: "BTC", name: "Bitcoin", type: "crypto" },
    { symbol: "ETH", name: "Ethereum", type: "crypto" },
    { symbol: "XRP", name: "XRP", type: "crypto" },
    { symbol: "SOL", name: "Solana", type: "crypto" },
    { symbol: "DOGE", name: "Dogecoin", type: "crypto" },
    { symbol: "ADA", name: "Cardano", type: "crypto" },
    { symbol: "LINK", name: "Chainlink", type: "crypto" },
    { symbol: "AVAX", name: "Avalanche", type: "crypto" },
    { symbol: "DOT", name: "Polkadot", type: "crypto" },
    { symbol: "MATIC", name: "Polygon", type: "crypto" },
    { symbol: "SHIB", name: "Shiba Inu", type: "crypto" },
    { symbol: "LTC", name: "Litecoin", type: "crypto" },
    { symbol: "UNI", name: "Uniswap", type: "crypto" },
    { symbol: "ATOM", name: "Cosmos", type: "crypto" },
    { symbol: "XLM", name: "Stellar", type: "crypto" },
    { symbol: "ALGO", name: "Algorand", type: "crypto" },
    { symbol: "VET", name: "VeChain", type: "crypto" },
    { symbol: "NEAR", name: "NEAR Protocol", type: "crypto" },
    { symbol: "FTM", name: "Fantom", type: "crypto" },
    { symbol: "SAND", name: "The Sandbox", type: "crypto" },
    { symbol: "MANA", name: "Decentraland", type: "crypto" },
    { symbol: "AXS", name: "Axie Infinity", type: "crypto" },
    { symbol: "APE", name: "ApeCoin", type: "crypto" },
    { symbol: "CRO", name: "Cronos", type: "crypto" },
    { symbol: "FIL", name: "Filecoin", type: "crypto" },
    { symbol: "AAVE", name: "Aave", type: "crypto" },
    { symbol: "MKR", name: "Maker", type: "crypto" },
    { symbol: "COMP", name: "Compound", type: "crypto" },
    { symbol: "SNX", name: "Synthetix", type: "crypto" },
  ];

  const allAssets = [
    ...top100Stocks.map(s => ({ ...s, type: "stock" })),
    ...topETFs.map(e => ({ ...e, type: "etf" })),
    ...topMutualFunds.map(m => ({ ...m, type: "mutual_fund" })),
    ...cryptoAssets,
  ];

  const filteredSuggestions = debouncedQuery.trim()
    ? (() => {
        const query = debouncedQuery.toLowerCase().trim();

        const score = (asset: { symbol: string; name: string }) => {
          const sym = asset.symbol.toLowerCase();
          const name = asset.name.toLowerCase();

          // Exact matches first
          if (sym === query) return 0;
          if (name === query) return 1;

          // Symbol or name prefix
          const symPrefix = sym.startsWith(query);
          const namePrefix = name.startsWith(query);
          if (symPrefix) return 10;
          if (namePrefix) return 11;

          // Word prefix (a word in the name starts with query)
          const wordPrefix = name.split(/\s+/).some((w) => w.startsWith(query));
          if (wordPrefix) return 20;

          // Contains match (symbol or name contains the query anywhere)
          const symContains = sym.includes(query);
          const nameContains = name.includes(query);
          if (symContains) return 30;
          if (nameContains) return 31;

          return 999; // no match
        };

        return allAssets
          .map((asset) => ({ asset, score: score(asset) }))
          .filter((x) => x.score < 999)
          .sort((a, b) => {
            if (a.score !== b.score) return a.score - b.score;
            // Tie-breakers: prefer the shortest match overall (symbol + name length)
            const lenA = a.asset.symbol.length + a.asset.name.length;
            const lenB = b.asset.symbol.length + b.asset.name.length;
            return lenA - lenB;
          })
          .slice(0, 8)
          .map((x) => x.asset);
      })()
    : [];

  // Dynamic, market-wide symbol search (Yahoo). Ensures any listed security
  // is reachable even if it's not in our static list.
  const { results: remoteSuggestions } = useSymbolSearch(debouncedQuery, 1, 250);

  // Merge: local matches first, then any remote symbols we don't already show.
  const verdicts = useMarketVerdicts();
  function submitSearch() {
    const t = searchQuery.trim();
    if (!t) return;
    const pick = mergedSuggestions.find((x) => x.symbol.toUpperCase() === t.toUpperCase()) ?? mergedSuggestions[0];
    if (pick) handleQuickSearch(pick.symbol);
    else if (/^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/.test(t)) handleQuickSearch(t);
    else void handleSearch();
  }
  const mergedSuggestions = (() => {
    const seen = new Set(filteredSuggestions.map((s: any) => s.symbol.toUpperCase()));
    const remote = remoteSuggestions
      .filter((r) => r.symbol && !seen.has(r.symbol.toUpperCase()))
      .map((r) => ({ symbol: r.symbol, name: r.name, type: r.type }));
    return [...filteredSuggestions, ...remote].slice(0, 15);
  })();


  return (
    <div className="min-h-screen bg-background relative">

      <Header />
      
      <main
        data-scene="analytics"
        className="relative mx-auto w-full max-w-[1280px] py-8"
        style={{ paddingInline: "clamp(1.5rem, 4vw, 3rem)" }}
      >
        {/* Editorial header + search */}
        <section className="relative z-20 mb-8 overflow-visible">
          <Reveal>
          <Badge>Markets</Badge>
          <DisplayTitle as="h1" before="Every stock, " accent="valued" after="." className="mt-4 !text-[clamp(2.25rem,4.4vw,3.75rem)]" />
          <p className="r-lead mt-4 max-w-[560px]">Live quotes, sectors and movers, with our fair value beside the price.</p>

          {/* Main Search Bar */}
          <div className="relative mt-5 w-full">
            <Search className="pointer-events-none absolute left-5 top-1/2 z-10 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              aria-label="Search stocks, ETFs and crypto"
              placeholder="Search any stock, ETF, or crypto (e.g., AAPL, TSLA, BTC)..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowSuggestions(true);
                setActiveSuggestion(-1);
                // Clear previous search results when typing again
                if (searchResults.length > 0) {
                  setSearchResults([]);
                }
              }}
              onKeyDown={handleKeyDown}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => {
                // Delay hiding suggestions to allow click to register
                setTimeout(() => setShowSuggestions(false), 200);
              }}
              className="r-input !h-14 !rounded-full !border-white/[0.14] !bg-[rgba(12,13,14,0.62)] !pl-12 pr-36 !text-base focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            {searchQuery && (
              <button
                onClick={clearSearch}
                aria-label="Clear search"
                className="absolute right-[6.5rem] top-1/2 z-10 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => submitSearch()}
              disabled={isSearching || !searchQuery.trim()}
              className="r-pill r-pill-accent r-pill-sm !absolute right-1.5 top-1/2 z-10 -translate-y-1/2 disabled:opacity-50"
            >
              {isSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              Search
            </button>

            <SearchSuggestions
              suggestions={mergedSuggestions}
              onSelect={(asset) => handleQuickSearch(asset.symbol)}
              visible={showSuggestions && searchQuery.length > 0}
              query={searchQuery}
              activeIndex={activeSuggestion}
            />
          </div>


          {/* Popular Searches */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-muted-foreground">
              Popular
            </span>
            {popularSearches.map((item) => (
              <button
                key={item.symbol}
                onClick={() => handleQuickSearch(item.symbol)}
                className="rounded-md border border-border bg-card px-2.5 py-1 font-mono text-xs text-foreground hover:border-primary hover:text-primary"
              >
                {item.symbol}
              </button>
            ))}
            <span className="ml-auto hidden sm:inline-flex items-center rounded-md border border-border/30 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">/</span>
          </div>

          {/* Watchlist strip — starred securities with live prices */}
          {watchlist.length > 0 && searchResults.length === 0 && (
            <div className="mt-5">
              <p className="mb-2 text-xs font-medium text-muted-foreground">Watchlist</p>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                {watchlist.map((entry) => {
                  const quote = liveQuotes[entry.symbol];
                  const cached = priceCache[entry.symbol];
                  const pct = quote ? quote.dp : safeNumber(cached?.changePercent, 0);
                  const price = quote ? formatPrice(quote.c) : cached?.price;
                  const positive = pct >= 0;
                  return (
                    <button
                      key={entry.symbol}
                      onClick={() => navigate(`/stock/${entry.symbol}`)}
                      onMouseEnter={prefetchStockPage}
                      className="flex flex-shrink-0 items-center gap-2.5 rounded-md border border-border bg-card px-3 py-1.5 hover:border-primary"
                    >
                      <Star className="watch-star active w-3 h-3" />
                      <span className="font-mono text-xs font-semibold text-foreground">{entry.symbol}</span>
                      {price && price !== "—" && (
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">${price}</span>
                      )}
                      {(quote || cached) && (
                        <span className={cn("text-xs tabular-nums", positive ? "text-success" : "text-destructive")}>
                          {positive ? "+" : ""}{pct.toFixed(2)}%
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          </Reveal>
        </section>


        {/* Search Results Banner */}
        {searchResults.length > 0 && (
          <div className="flex items-center justify-between mb-4 rounded-md border border-border bg-card px-4 py-2.5">
            <div className="flex items-center gap-2">
                            <span className="font-medium text-foreground">
                Search results for "{searchQuery}"
              </span>
              <span className="text-sm text-muted-foreground">
                ({searchResults.length} found)
              </span>
            </div>
            <Button variant="ghost" size="sm" onClick={clearSearch}>
              <X className="w-4 h-4 mr-1" />
              Clear
            </Button>
          </div>
        )}

        {loadFailed && searchResults.length === 0 && (
          <div className="mb-5">
            <Unavailable label="Live market data is unavailable right now. Figures below may be out of date." onRetry={fetchMarketData} />
          </div>
        )}

        {/* Index chips */}
        {searchResults.length === 0 && <Reveal><IndicesBar /></Reveal>}

        {/* Sector heat map */}
        {searchResults.length === 0 && (
          <Reveal>
          <SectorHeatMap
            sectors={sectorProxies.map((sector) => {
              const quote = liveQuotes[sector.symbol];
              const cached = priceCache[sector.symbol];
              const changePercent = quote ? quote.dp : safeNumber(cached?.changePercent, 0);
              return {
                symbol: sector.symbol,
                name: sector.name,
                weight: sector.weight,
                changePercent,
                hasPrice: !!quote || (!!cached && cached.price !== "—"),
              };
            })}
            onSelect={(symbol) => navigate(`/stock/${symbol}`)}
          />
          </Reveal>
        )}

        {/* Asset category tabs */}
        {searchResults.length === 0 && (
          <div className="mb-5 flex items-center gap-1 overflow-x-auto border-b border-border">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative whitespace-nowrap px-3 py-2.5 text-sm font-medium transition-colors",
                    isActive ? "text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      "absolute inset-x-2 -bottom-px h-0.5",
                      isActive ? "bg-primary opacity-100" : "opacity-0",
                    )}
                  />
                </button>
              );
            })}
          </div>
        )}

        {/* Section header */}
        {searchResults.length === 0 && (
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-foreground">
                {activeTab === "all" ? "All Markets" :
                 activeTab === "stocks" ? "Stocks" :
                 activeTab === "etf" ? "ETFs" :
                 activeTab === "crypto" ? "Crypto" :
                 activeTab === "sectors" ? "Market Sectors" :
                 "Mutual Funds"}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground tabular-nums">
                  Updated {clock} ET
                </span>
                <span className="flex items-center gap-1.5">
                  <span className={cn("h-1.5 w-1.5 rounded-full", isMarketOpen ? "bg-success" : "bg-muted-foreground")} />
                  <span className="text-xs text-muted-foreground">
                    {isMarketOpen ? "Market Open" : "Market Closed"}
                  </span>
                </span>
                {isDelayed && (
                  <span className="text-xs text-muted-foreground">Delayed data</span>
                )}
              </div>
            </div>
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  (isRefreshing || isLiveFetching) && "animate-spin",
                )}
              />
              Refresh
            </button>
          </div>
        )}

        {/* Sectors Grid */}
        {searchResults.length === 0 && activeTab === "sectors" && (() => {
          const sectorData = sectorProxies.map((sec) => {
            const cached = priceCache[sec.symbol];
            return {
              ...sec,
              price: cached?.price ?? "—",
              changePercent: safeNumber(cached?.changePercent, 0),
              change: safeNumber(cached?.change, 0),
              sparkline: cached?.sparkline,
              hasPrice: !!cached && cached.price !== "—",
            };
          });
          const sorted = [...sectorData].sort((a, b) => b.changePercent - a.changePercent);
          const withPrice = sorted.filter((s) => s.hasPrice);
          const avg = withPrice.length
            ? withPrice.reduce((sum, s) => sum + s.changePercent, 0) / withPrice.length
            : 0;
          const leader = withPrice[0];
          const laggard = withPrice[withPrice.length - 1];

          return (
            <Reveal>
              <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <span className="text-muted-foreground">Sector average <span className={cn("ml-1 font-medium tabular-nums", avg >= 0 ? "text-success" : "text-destructive")}>{avg >= 0 ? "+" : ""}{avg.toFixed(2)}%</span></span>
                <span className="text-muted-foreground">Leading <span className="ml-1 font-medium text-foreground">{leader ? leader.name : "—"}</span></span>
                <span className="text-muted-foreground">Lagging <span className="ml-1 font-medium text-foreground">{laggard ? laggard.name : "—"}</span></span>
              </div>
              <div className="overflow-x-auto surface">
                <table className="w-full text-[13px]">
                  <thead><tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="px-3 py-2 text-left font-medium">Sector</th>
                    <th className="px-3 py-2 text-left font-medium">ETF</th>
                    <th className="px-3 py-2 text-right font-medium">Price</th>
                    <th className="px-3 py-2 text-right font-medium">Change</th>
                    <th className="w-28 px-3 py-2 text-right font-medium">Today</th>
                  </tr></thead>
                  <tbody>{sorted.map((sec) => {
                    const isPositive = sec.changePercent >= 0;
                    return (
                      <tr key={sec.symbol} onClick={() => navigate(`/stock/${sec.symbol}`)} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/50">
                        <td className="whitespace-nowrap px-3 py-2 text-foreground">{sec.name}</td>
                        <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{sec.symbol}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{sec.hasPrice ? `$${sec.price}` : "—"}</td>
                        <td className={cn("px-3 py-2 text-right tabular-nums", !sec.hasPrice ? "text-muted-foreground" : isPositive ? "text-success" : "text-destructive")}>{sec.hasPrice ? `${isPositive ? "+" : ""}${sec.changePercent.toFixed(2)}%` : "—"}</td>
                        <td className="px-3 py-2"><div className="ml-auto h-6 w-24">
                          <SparklineChart data={sec.sparkline && sec.sparkline.length ? sec.sparkline : generateSparkline(sec.symbol, sec.changePercent)} positive={isPositive} />
                        </div></td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            </Reveal>
          );
        })()}

        {/* Market Table */}
        {(searchResults.length > 0 || activeTab !== "sectors") && (
        <Reveal>
        <div className="surface">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">#</th>
                  <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">Asset</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">Price</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">Change</th>
                  <th className="hidden px-3 py-2 text-right text-xs font-medium text-muted-foreground lg:table-cell">Market Cap</th>
                  <th className="hidden px-3 py-2 text-right text-xs font-medium text-muted-foreground lg:table-cell">Volume</th>
                  <th className="hidden px-3 py-2 text-right text-xs font-medium text-muted-foreground md:table-cell">Day Range</th>
                  <th className="w-28 px-3 py-2 text-right text-xs font-medium text-muted-foreground">Chart</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  [...Array(12)].map((_, i) => (
                    <tr key={i} className="border-b border-border/60 animate-pulse">
                      <td className="px-3 py-2"><div className="h-4 bg-muted rounded w-6" /></td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-3">
                          <div className="w-7 h-7 rounded-md bg-muted" />
                          <div>
                            <div className="h-4 bg-muted rounded w-16 mb-1" />
                            <div className="h-3 bg-muted rounded w-24" />
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right"><div className="h-4 bg-muted rounded w-20 ml-auto" /></td>
                      <td className="px-3 py-2 text-right"><div className="h-4 bg-muted rounded w-16 ml-auto" /></td>
                      <td className="hidden px-3 py-2 text-right lg:table-cell"><div className="h-4 bg-muted rounded w-16 ml-auto" /></td>
                      <td className="hidden px-3 py-2 text-right lg:table-cell"><div className="h-4 bg-muted rounded w-14 ml-auto" /></td>
                      <td className="hidden px-3 py-2 text-right md:table-cell"><div className="h-4 bg-muted rounded w-20 ml-auto" /></td>
                      <td className="px-3 py-2 text-right"><div className="h-6 bg-muted rounded w-24 md:w-32 ml-auto" /></td>
                    </tr>
                  ))
                ) : displayData.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-12 text-center">
                      <div className="flex flex-col items-center gap-3">
                                                <p className="text-muted-foreground">
                          {searchQuery 
                            ? "No results found. Try searching for a different symbol." 
                            : "No data available."}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  visibleDisplayData.map((item, index) => {
                    const isPositive = item.change >= 0;
                    const hasPrice = item.price !== "—";
                    const isLoadingThis = loadingSymbol === item.symbol;
                    
                    return (
                      <tr
                        key={item.symbol}
                        className="group cursor-pointer border-b border-border/60 last:border-0 hover:bg-muted/50"
                        onClick={() => navigate(`/stock/${item.symbol}`)}
                        onMouseEnter={prefetchStockPage}
                      >
                        <td className="px-3 py-2 text-muted-foreground tabular-nums">{index + 1}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-3">
                            <div className={cn(
                              "w-7 h-7 shrink-0 rounded-md flex items-center justify-center font-semibold text-[10px] overflow-hidden bg-secondary",
                              "text-foreground"
                            )}>
                              <img
                                src={`https://assets.parqet.com/logos/symbol/${item.symbol}`}
                                alt={item.symbol}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  target.style.display = 'none';
                                  if (target.nextElementSibling) (target.nextElementSibling as HTMLElement).style.display = 'flex';
                                }}
                              />
                              <span className="hidden items-center justify-center w-full h-full">
                                {item.symbol.slice(0, 2)}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 font-mono text-[13px] font-medium leading-tight text-foreground">
                                {item.symbol}
                                <button
                                  aria-label={isWatched(item.symbol) ? `Remove ${item.symbol} from watchlist` : `Add ${item.symbol} to watchlist`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleWatch({ symbol: item.symbol, name: item.name, type: item.type });
                                  }}
                                  className={cn(
                                    "transition-opacity duration-200",
                                    isWatched(item.symbol) ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100",
                                  )}
                                >
                                  <Star className={cn("watch-star w-3.5 h-3.5", isWatched(item.symbol) && "active")} />
                                </button>
                                {verdicts[item.symbol.toUpperCase().replace(/\./g, "-")] && (() => {
                                  const vd = verdicts[item.symbol.toUpperCase().replace(/\./g, "-")];
                                  return (
                                    <span data-testid="verdict-chip" className={cn("rounded px-1.5 py-px font-sans text-[10px] font-medium",
                                      vd.verdict === "Undervalued" ? "bg-success/15 text-success" : vd.verdict === "Overvalued" ? "bg-destructive/15 text-destructive" : "bg-secondary text-muted-foreground")}>
                                      {vd.verdict}{vd.upside != null && ` ${fmtSignedPct(vd.upside, 0)}`}
                                    </span>
                                  );
                                })()}
                              </p>
                              <p className="max-w-[10rem] truncate text-xs text-muted-foreground sm:max-w-xs">{item.name}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isLoadingThis ? (
                            <Loader2 className="w-4 h-4 animate-spin ml-auto text-muted-foreground" />
                          ) : hasPrice ? (
                            <div className="flex items-center justify-end gap-2">
                              <p
                                key={`${item.symbol}-${item.price}`}
                                className={cn(
                                  "tabular-nums text-foreground",
                                  item.tick === "up" && "price-flash-up",
                                  item.tick === "down" && "price-flash-down",
                                )}
                              >
                                ${item.price}
                              </p>
                              {item.delayed && (
                                <span className="text-[11px] text-muted-foreground">delayed</span>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center justify-end gap-2">
                              <span className="text-muted-foreground">—</span>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {hasPrice ? (
                            <span className={cn("tabular-nums", isPositive ? "text-success" : "text-destructive")}>
                              {isPositive ? "+" : ""}{safeNumber(item.changePercent).toFixed(2)}%
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="hidden px-3 py-2 text-right text-muted-foreground tabular-nums lg:table-cell">
                          {compact(item.marketCap)}
                        </td>
                        <td className="hidden px-3 py-2 text-right text-muted-foreground tabular-nums lg:table-cell">
                          {compact(item.volumeShares)}
                        </td>
                        <td className="hidden px-3 py-2 text-right text-muted-foreground tabular-nums md:table-cell">
                          {item.dayLow && item.dayHigh
                            ? `${formatPrice(item.dayLow)} – ${formatPrice(item.dayHigh)}`
                            : "—"}
                        </td>
                        <td className="w-28 px-3 py-2 text-right">
                          <div className="ml-auto h-6 w-24">
                            <SparklineChart data={item.sparkline || []} positive={isPositive} />
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
        </Reveal>
        )}

        {(searchResults.length > 0 || activeTab !== "sectors") && visibleRows < displayData.length && (
          <div className="flex justify-center mt-4">
            <Button variant="outline" size="sm" onClick={() => setVisibleRows((count) => Math.min(count + 30, displayData.length))}>
              Load more assets
            </Button>
          </div>
        )}

        {/* Info Section */}
        <Reveal className="mt-6 surface p-4">
          <h3 className="mb-1 text-foreground">About market data</h3>
          <p className="text-sm text-muted-foreground">
            Browse the top 100 US stocks by market cap, popular ETFs, mutual funds, and how the eleven S&P 500 sectors are moving today.
            Prices update automatically when you switch tabs. Use the search bar to find any publicly traded asset.
            Real-time quotes, fundamentals and crypto pricing are provided by Finnhub, refreshed every 15 seconds. Sector moves are tracked via SPDR sector ETFs.
          </p>
        </Reveal>

        <p className="mt-3 text-center text-xs text-muted-foreground">Prices refresh every 15 seconds.</p>
      </main>
    </div>
  );
};

export default Markets;
