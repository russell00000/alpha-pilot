import { useQuery } from "@tanstack/react-query";
import { securityType, instrumentLabel, type AssetKind } from "@/lib/securityType";
import { useValuation } from "@/lib/valuation";
import { useState, useEffect, useCallback, useRef, lazy, Suspense } from "react";
import { PRICE_RANGES } from "@/components/charts/priceRanges";
const PriceChart = lazy(() => import("@/components/charts/PriceChart"));
import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, TrendingUp, TrendingDown, RefreshCw, Loader2, ExternalLink, Eye, Newspaper, Star } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import AiAnalysis from "@/components/valuation/AiAnalysis";
import { useToast } from "@/hooks/use-toast";
import { useWatchlist } from "@/hooks/useWatchlist";
import ValuationSection from "@/components/valuation/ValuationSection";
import {
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Area,
  ComposedChart,
  CartesianGrid,
  ReferenceLine,
  Line,
} from "recharts";

interface StockData {
  symbol: string;
  name: string;
  price: string;
  change: number;
  changePercent: number;
  volume: string;
  type: AssetKind;
  high?: string;
  low?: string;
  open?: string;
  previousClose?: string;
  marketCap?: string;
}

interface StockDetails {
  week52High: number;
  week52Low: number;
  marketCap: number;
  peRatio: number;
  eps: number;
  dividend: number;
  avgVolume: number;
}

interface StockAnalysis {
  summary: string;
  bull_case: string[];
  bear_case: string[];
  key_drivers_and_risks: string[];
  what_the_valuation_assumes: string[];
  what_would_change_our_view: string[];
  verdict: string;
  generated_at: string;
  valuation_as_of: string;
  headlines: { headline: string; source: string; date: string; url: string | null }[];
}



interface HistoricalDataPoint {
  date: string;
  price: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  displayDate: string;
}

const timeRanges = [
  { id: "1D", label: "1D", days: 1 },
  { id: "1W", label: "1W", days: 7 },
  { id: "1M", label: "1M", days: 30 },
  { id: "3M", label: "3M", days: 90 },
  { id: "6M", label: "6M", days: 180 },
  { id: "1Y", label: "1Y", days: 365 },
  { id: "5Y", label: "5Y", days: 1825 },
  { id: "ALL", label: "All", days: 0 },
];

const StockDetail = () => {
  const { symbol } = useParams<{ symbol: string }>();
  const { toggle: toggleWatch, isWatched } = useWatchlist();
  const navigate = useNavigate();
  const { toast } = useToast();
  
  const [quote, setStockData] = useState<StockData | null>(null);
  const [stockDetails, setStockDetails] = useState<StockDetails | null>(null);
  const [stockAnalysis, setStockAnalysis] = useState<StockAnalysis | null>(null);
  const [historicalData, setHistoricalData] = useState<HistoricalDataPoint[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingChart, setIsLoadingChart] = useState(true);
  const [histError, setHistError] = useState(false);
  const [histAsOf, setHistAsOf] = useState<Date | null>(null);
  const [isLoadingAnalysis, setIsLoadingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  // Remember the last chart timeframe across visits.
  const [activeRange, setActiveRange] = useState(() => {
    try { const r = localStorage.getItem("vantage:chart-range"); return PRICE_RANGES.some(x => x.id === r) ? r! : "1M"; } catch { return "1M"; }
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [insiderView, setInsiderView] = useState(false);

  // "Why did <sym> move today" — refetches when user navigates between symbols.
  type WhyMoved = {
    symbol: string;
    changePct: number | null;
    summary: string;
    headlines: { title: string; url: string; source: string }[];
  };
  const [whyMoved, setWhyMoved] = useState<WhyMoved | null>(null);
  const [isLoadingWhy, setIsLoadingWhy] = useState(false);

  // Fallback stock names
  const stockNames: Record<string, string> = {
    AAPL: "Apple Inc.", MSFT: "Microsoft Corp.", GOOGL: "Alphabet Inc.", AMZN: "Amazon.com Inc.",
    NVDA: "NVIDIA Corp.", META: "Meta Platforms", TSLA: "Tesla Inc.", V: "Visa Inc.",
    JPM: "JPMorgan Chase", WMT: "Walmart Inc.", SPY: "SPDR S&P 500 ETF", QQQ: "Invesco QQQ Trust",
    BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana",
  };

  const ticker = symbol?.toUpperCase() ?? "";
  const listing = useQuery({
    queryKey: ["security-type", ticker], enabled: !!ticker, staleTime: 3600000, retry: false,
    queryFn: async () => {
      const query = supabase.from("securities_universe").select("name,asset_type").eq("is_active", true);
      const bySymbol = ticker.includes("-") ? query.in("symbol", [ticker, ticker.replace(/-/g, ".")]) : query.eq("symbol", ticker);
      const { data, error } = await bySymbol.maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const kind = securityType(ticker, listing.data?.asset_type, quote?.type);
  const instrument = instrumentLabel(kind);
  const stockData: StockData | null = kind ? {
    symbol:ticker, name:listing.data?.name ?? stockNames[ticker] ?? ticker,
    price:"—", change:0, changePercent:0, volume:"—", ...quote, type:kind,
  } : null;
  // A confirmed listing can start valuation while the market quote is in flight.
  const valuation = useValuation(ticker, kind === "stock" && !listing.isPending);

  const fetchStockData = useCallback(async () => {
    if (!symbol) return;
    try {
      const { data, error } = await supabase.functions.invoke("market-data", {
        body: { symbols: [symbol.toUpperCase()] },
      });
      if (error) throw error;
      const row = data?.data?.[0];
      if (row?.symbol?.toUpperCase().replace(/\./g, "-") !== symbol.toUpperCase().replace(/\./g, "-"))
        throw new Error("No matching quote");
      setStockData(row);
    } catch {
      setStockData(null);
      toast({title: "Limited data", description: "The current quote is unavailable."});
    } finally {
      setIsLoading(false);
    }
  }, [symbol, toast]);

  const fetchHistoricalData = useCallback(async (range: string) => {
    if (!symbol) return;

    // 5-minute sessionStorage cache keyed by symbol+range. Historical candles
    // barely move intraday and the fetch is by far the slowest part of this page.
    const cacheKey = `hist:${symbol.toUpperCase()}:${range}`;
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.t && Date.now() - parsed.t < 5 * 60 * 1000 && Array.isArray(parsed.data)) {
          setHistoricalData(parsed.data);
          setHistError(false);
          setHistAsOf(new Date(parsed.t));
          setIsLoadingChart(false);
          return;
        }
      }
    } catch { /* ignore cache errors */ }

    setIsLoadingChart(true);
    setHistError(false);
    try {
      const { data, error } = await supabase.functions.invoke("market-data", {
        body: { 
          historical: true, 
          symbol: symbol.toUpperCase(),
          range 
        },
      });

      if (error) throw error;

      if (data?.data && Array.isArray(data.data) && data.data.length > 0) {
        setHistoricalData(data.data);
        setHistAsOf(new Date());
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({ t: Date.now(), data: data.data }));
        } catch { /* quota — ignore */ }
      } else {
        setHistoricalData([]);
        setHistError(true);
      }
    } catch (err) {
      console.error("Error fetching historical data:", err);
      setHistoricalData([]);
      setHistError(true);
    } finally {
      setIsLoadingChart(false);
    }
  }, [symbol]);

  const generateMockHistoricalData = (range: string) => {
    const rangeConfig = timeRanges.find(r => r.id === range);
    const days = rangeConfig?.days || 30;
    const actualDays = days === 0 ? 3650 : days;
    
    const basePrice = stockData?.price ? parseFloat(stockData.price) : 150;
    const data: HistoricalDataPoint[] = [];
    
    // Calculate data points based on range for smooth, detailed charts
    let numPoints: number;
    if (actualDays <= 1) {
      numPoints = 78; // 5-min intervals for 6.5hr trading day
    } else if (actualDays <= 7) {
      numPoints = actualDays * 12; // Every 30 min
    } else if (actualDays <= 30) {
      numPoints = actualDays * 2; // Every 12 hours
    } else if (actualDays <= 90) {
      numPoints = actualDays;
    } else if (actualDays <= 365) {
      numPoints = Math.min(365, actualDays);
    } else {
      numPoints = Math.min(500, Math.ceil(actualDays / 7)); // Weekly for long ranges
    }
    
    // Start price calculation - work backwards from current price
    // Deterministic seed per symbol+range so the mock chart is stable across renders
    const seedStr = `${symbol}-${range}`;
    let seed = 0;
    for (let i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    const endPrice = basePrice;
    const trendDirection = rand() > 0.4 ? 1 : -1; // Slight bullish bias
    const overallTrendStrength = (rand() * 0.3 + 0.1) * trendDirection;
    const startPrice = endPrice / (1 + overallTrendStrength);
    
    let currentPrice = startPrice;
    
    // Volatility settings based on time range
    const baseVolatility = actualDays <= 1 ? 0.003 : 
                          actualDays <= 7 ? 0.008 : 
                          actualDays <= 30 ? 0.015 : 
                          actualDays <= 90 ? 0.02 : 0.025;
    
    // Generate trend phases for realistic movement
    const numPhases = Math.max(3, Math.floor(numPoints / 20));
    const phases: { trend: number; volatility: number; length: number }[] = [];
    let remainingPoints = numPoints;
    
    for (let i = 0; i < numPhases; i++) {
      const isLastPhase = i === numPhases - 1;
      const phaseLength = isLastPhase ? remainingPoints : Math.floor(remainingPoints / (numPhases - i) * (0.5 + rand()));
      remainingPoints -= phaseLength;
      
      phases.push({
        trend: (rand() - 0.45) * baseVolatility * 3,
        volatility: baseVolatility * (0.5 + rand() * 1.5),
        length: phaseLength
      });
    }
    
    let phaseIndex = 0;
    let pointsInPhase = 0;
    let currentPhase = phases[0];
    
    // Base volume varies by stock price
    const avgVolume = basePrice > 500 ? 500000 : basePrice > 100 ? 2000000 : 5000000;
    
    for (let i = 0; i < numPoints; i++) {
      // Phase management
      if (pointsInPhase >= currentPhase.length && phaseIndex < phases.length - 1) {
        phaseIndex++;
        currentPhase = phases[phaseIndex];
        pointsInPhase = 0;
      }
      pointsInPhase++;
      
      // Calculate date/time
      const date = new Date();
      if (actualDays <= 1) {
        // Intraday: 9:30 AM to 4:00 PM
        const minutesFromStart = Math.floor((i / numPoints) * 390);
        date.setHours(9, 30 + minutesFromStart, 0, 0);
      } else {
        const daysBack = Math.floor((1 - i / numPoints) * actualDays);
        date.setDate(date.getDate() - daysBack);
      }
      
      // Price movement with momentum and mean reversion
      const momentum = i > 0 && data.length > 0 
        ? (currentPrice - data[data.length - 1].price) / currentPrice * 0.3 
        : 0;
      
      const meanReversion = (endPrice - currentPrice) / endPrice * 0.01;
      const randomWalk = (rand() - 0.5) * currentPhase.volatility;
      const trend = currentPhase.trend;
      
      const priceChange = trend + randomWalk + momentum + meanReversion;
      currentPrice = currentPrice * (1 + priceChange);
      currentPrice = Math.max(currentPrice, basePrice * 0.2);
      currentPrice = Math.min(currentPrice, basePrice * 2);
      
      // Generate OHLC data
      const intraVolatility = currentPhase.volatility * 0.5;
      const open = currentPrice * (1 + (rand() - 0.5) * intraVolatility);
      const high = Math.max(currentPrice, open) * (1 + rand() * intraVolatility);
      const low = Math.min(currentPrice, open) * (1 - rand() * intraVolatility);
      
      // Volume with some randomness and spikes
      const volumeMultiplier = rand() > 0.95 ? (2 + rand() * 3) : (0.5 + rand());
      const volume = Math.floor(avgVolume * volumeMultiplier / numPoints * 100);
      
      // Format display date
      let displayDate: string;
      if (actualDays <= 1) {
        displayDate = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      } else if (actualDays <= 7) {
        displayDate = date.toLocaleDateString([], { weekday: 'short', hour: 'numeric' });
      } else if (actualDays <= 90) {
        displayDate = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
      } else if (actualDays <= 365) {
        displayDate = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
      } else {
        displayDate = date.toLocaleDateString([], { month: 'short', year: '2-digit' });
      }
      
      data.push({
        date: date.toISOString(),
        price: parseFloat(currentPrice.toFixed(2)),
        open: parseFloat(open.toFixed(2)),
        high: parseFloat(high.toFixed(2)),
        low: parseFloat(low.toFixed(2)),
        volume,
        displayDate,
      });
    }
    
    // Ensure last point matches current price
    if (data.length > 0 && stockData?.price && stockData.price !== "—") {
      const lastPoint = data[data.length - 1];
      lastPoint.price = parseFloat(stockData.price);
      lastPoint.high = Math.max(lastPoint.high, lastPoint.price);
      lastPoint.low = Math.min(lastPoint.low, lastPoint.price);
    }
    
    setHistoricalData(data);
  };

  const fetchStockDetails = useCallback(async () => {
    if (!symbol) return;
    
    try {
      const { data, error } = await supabase.functions.invoke("market-data", {
        body: { details: true, symbol: symbol.toUpperCase() },
      });

      if (error) throw error;
      if (data?.data) {
        setStockDetails(data.data);
      }
    } catch (err) {
      console.error("Error fetching stock details:", err);
    }
  }, [symbol]);

  const fetchStockAnalysis = useCallback(async () => {
    if (!symbol) return;
    
    setIsLoadingAnalysis(true);
    try {
      setAnalysisError(null);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setAnalysisError("Sign in to see the AI analysis of our valuation."); return; }
      const { data, error } = await supabase.functions.invoke("stock-analysis", { body: { symbol: symbol.toUpperCase() } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const detail = ctx ? await ctx.json().catch(() => null) : null;
        setAnalysisError(detail?.error ?? "AI analysis is temporarily unavailable.");
        return;
      }
      if (data?.data) {
        setStockAnalysis(data.data);
      }
    } catch (err) {
      console.error("Error fetching stock analysis:", err);
      setAnalysisError("AI analysis is temporarily unavailable.");
    } finally {
      setIsLoadingAnalysis(false);
    }
  }, [symbol]);

  // The explanation endpoint reads the valuation again. Start it only after
  // the model has saved a usable result, avoiding parallel cold calculations.
  const explained = useRef<string | null>(null);
  useEffect(() => {
    const result = valuation.data;
    if (listing.isPending || kind !== "stock" || !result || result.fair_value == null ||
        result.verdict.label === "Valuation under review" || explained.current === result.as_of) return;
    explained.current = result.as_of;
    void fetchStockAnalysis();
  }, [valuation.data, kind, listing.isPending, fetchStockAnalysis]);

  useEffect(() => {
    fetchStockData();
    fetchStockDetails();
    fetchHistoricalData(activeRange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  // Re-fetch the chart only when the user changes the range.
  const isInitialRange = useRef(true);
  useEffect(() => {
    if (isInitialRange.current) { isInitialRange.current = false; return; }
    fetchHistoricalData(activeRange);
  }, [activeRange, fetchHistoricalData]);

  // Fetch the daily "why did it move" explanation whenever the symbol changes.
  useEffect(() => {
    if (!symbol) return;
    let cancelled = false;
    setIsLoadingWhy(true);
    setWhyMoved(null);
    supabase.functions
      .invoke("stock-why-moved", { body: { symbol } })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (!error && data?.summary) setWhyMoved(data as WhyMoved);
      })
      .finally(() => { if (!cancelled) setIsLoadingWhy(false); });
    return () => { cancelled = true; };
  }, [symbol]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchStockData();
    await fetchHistoricalData(activeRange);
    setIsRefreshing(false);
    toast({
      title: "Data refreshed",
      description: "Stock data has been updated",
    });
  };

  const handleRangeChange = (range: string) => {
    setActiveRange(range);
    try { localStorage.setItem("vantage:chart-range", range); } catch { /* ignore */ }
  };

  const isPositive = stockData ? stockData.change >= 0 : true;
  const chartColor = isPositive ? "hsl(var(--success))" : "hsl(var(--destructive))";

  const priceChange = historicalData.length > 1 
    ? historicalData[historicalData.length - 1].price - historicalData[0].price 
    : 0;
  const priceChangePercent = historicalData.length > 1 
    ? ((priceChange / historicalData[0].price) * 100) 
    : 0;

  // Calculate period stats for reference lines
  const periodHigh = historicalData.length > 0 ? Math.max(...historicalData.map(d => d.high || d.price)) : 0;
  const periodLow = historicalData.length > 0 ? Math.min(...historicalData.map(d => d.low || d.price)) : 0;
  const openingPrice = historicalData.length > 0 ? historicalData[0].price : 0;

  // Calculate moving averages and technical indicators
  const maWindow = activeRange === '1D' ? 10 : activeRange === '1W' ? 5 : activeRange === '1M' ? 7 : 20;
  const emaWindow = Math.floor(maWindow * 1.5);
  const rsiPeriod = 14;
  const bbPeriod = 20;
  const bbStdDev = 2;

  // Calculate RSI
  const calculateRSI = (prices: number[], period: number): (number | null)[] => {
    const rsi: (number | null)[] = [];
    for (let i = 0; i < prices.length; i++) {
      if (i < period) {
        rsi.push(null);
        continue;
      }
      let gains = 0, losses = 0;
      for (let j = i - period + 1; j <= i; j++) {
        const change = prices[j] - prices[j - 1];
        if (change > 0) gains += change;
        else losses -= change;
      }
      const avgGain = gains / period;
      const avgLoss = losses / period;
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      rsi.push(parseFloat((100 - (100 / (1 + rs))).toFixed(1)));
    }
    return rsi;
  };

  // Calculate EMA
  const calculateEMA = (prices: number[], period: number): (number | null)[] => {
    const ema: (number | null)[] = [];
    const multiplier = 2 / (period + 1);
    for (let i = 0; i < prices.length; i++) {
      if (i < period - 1) {
        ema.push(null);
      } else if (i === period - 1) {
        const sum = prices.slice(0, period).reduce((a, b) => a + b, 0);
        ema.push(parseFloat((sum / period).toFixed(2)));
      } else {
        const prevEma = ema[i - 1] as number;
        ema.push(parseFloat((((prices[i] - prevEma) * multiplier) + prevEma).toFixed(2)));
      }
    }
    return ema;
  };

  // Calculate Bollinger Bands
  const calculateBollingerBands = (prices: number[], period: number, stdDev: number) => {
    const bands: { upper: number | null; middle: number | null; lower: number | null }[] = [];
    for (let i = 0; i < prices.length; i++) {
      if (i < period - 1) {
        bands.push({ upper: null, middle: null, lower: null });
      } else {
        const slice = prices.slice(i - period + 1, i + 1);
        const mean = slice.reduce((a, b) => a + b, 0) / period;
        const variance = slice.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / period;
        const std = Math.sqrt(variance);
        bands.push({
          upper: parseFloat((mean + stdDev * std).toFixed(2)),
          middle: parseFloat(mean.toFixed(2)),
          lower: parseFloat((mean - stdDev * std).toFixed(2)),
        });
      }
    }
    return bands;
  };

  // Calculate VWAP
  const calculateVWAP = (data: HistoricalDataPoint[]): (number | null)[] => {
    const vwap: (number | null)[] = [];
    let cumulativeTPV = 0;
    let cumulativeVolume = 0;
    for (let i = 0; i < data.length; i++) {
      const typicalPrice = (data[i].high + data[i].low + data[i].price) / 3;
      cumulativeTPV += typicalPrice * data[i].volume;
      cumulativeVolume += data[i].volume;
      if (cumulativeVolume === 0) {
        vwap.push(null);
      } else {
        vwap.push(parseFloat((cumulativeTPV / cumulativeVolume).toFixed(2)));
      }
    }
    return vwap;
  };

  const prices = historicalData.map(d => d.price);
  const rsiValues = calculateRSI(prices, rsiPeriod);
  const emaValues = calculateEMA(prices, emaWindow);
  const bbValues = calculateBollingerBands(prices, bbPeriod, bbStdDev);
  const vwapValues = calculateVWAP(historicalData);

  // Calculate max volume for scaling
  const maxVolume = Math.max(...historicalData.map(d => d.volume || 0));

  const chartDataWithMA = historicalData.map((point, index) => {
    // Calculate simple moving average
    const start = Math.max(0, index - maWindow + 1);
    const windowData = historicalData.slice(start, index + 1);
    const ma = windowData.reduce((sum, p) => sum + p.price, 0) / windowData.length;
    
    return {
      ...point,
      ma: index >= maWindow - 1 ? parseFloat(ma.toFixed(2)) : null,
      ema: emaValues[index],
      rsi: rsiValues[index],
      bbUpper: bbValues[index].upper,
      bbMiddle: bbValues[index].middle,
      bbLower: bbValues[index].lower,
      vwap: vwapValues[index],
      volumeScaled: maxVolume > 0 ? (point.volume / maxVolume) * 100 : 0,
      highLow: [point.low, point.high],
      bbBand: bbValues[index].upper && bbValues[index].lower ? [bbValues[index].lower, bbValues[index].upper] : null,
    };
  });

  // Current technical indicators
  const latestData = chartDataWithMA[chartDataWithMA.length - 1];
  const currentRSI = latestData?.rsi;
  const currentVWAP = latestData?.vwap;
  const priceVsVWAP = currentVWAP && latestData ? ((latestData.price - currentVWAP) / currentVWAP * 100).toFixed(2) : null;
  const rsiSignal = currentRSI ? (currentRSI > 70 ? 'Overbought' : currentRSI < 30 ? 'Oversold' : 'Neutral') : null;

  // Support and Resistance levels (simple calculation based on recent highs/lows)
  const recentData = historicalData.slice(-Math.min(50, historicalData.length));
  const resistance = Math.max(...recentData.map(d => d.high));
  const support = Math.min(...recentData.map(d => d.low));

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const changeFromOpen = data.price - openingPrice;
      const changePercentFromOpen = openingPrice > 0 ? (changeFromOpen / openingPrice) * 100 : 0;
      const isUp = changeFromOpen >= 0;
      
      return (
        <div className={cn(
          "bg-popover border border-border rounded-xl p-3 shadow-2xl",
          insiderView ? "min-w-[340px]" : "min-w-[200px]"
        )}>
          <div className="flex items-center justify-between mb-2">
            <p className="text-muted-foreground text-xs font-medium">{data.displayDate}</p>
            <span className={cn(
              "text-xs font-medium px-1.5 py-0.5 rounded",
              isUp ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
            )}>
              {isUp ? "+" : ""}{changePercentFromOpen.toFixed(2)}%
            </span>
          </div>
          <p className="text-foreground font-bold text-2xl tracking-tight">${data.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
          
          {/* OHLC Grid */}
          <div className="grid grid-cols-4 gap-2 mt-3 pt-2 border-t border-border/50">
            <div className="text-center">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-0.5">Open</p>
              <p className="text-sm font-semibold text-foreground">${data.open?.toFixed(2)}</p>
            </div>
            <div className="text-center">
              <p className="text-[10px] text-success uppercase tracking-wide mb-0.5">High</p>
              <p className="text-sm font-semibold text-success">${data.high?.toFixed(2)}</p>
            </div>
            <div className="text-center">
              <p className="text-[10px] text-destructive uppercase tracking-wide mb-0.5">Low</p>
              <p className="text-sm font-semibold text-destructive">${data.low?.toFixed(2)}</p>
            </div>
            <div className="text-center">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-0.5">Vol</p>
              <p className="text-sm font-semibold text-foreground">{data.volume?.toLocaleString()}</p>
            </div>
          </div>
          
          {/* Extended Technical Indicators - Insider View Only */}
          {insiderView && (
            <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-border/30">
              <div className="text-center">
                <p className="text-[10px] text-primary uppercase tracking-wide mb-0.5">SMA {maWindow}</p>
                <p className="text-sm font-semibold text-primary">{data.ma ? `$${data.ma.toFixed(2)}` : '—'}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] text-amber-500 uppercase tracking-wide mb-0.5">EMA {emaWindow}</p>
                <p className="text-sm font-semibold text-amber-500">{data.ema ? `$${data.ema.toFixed(2)}` : '—'}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] text-violet-500 uppercase tracking-wide mb-0.5">VWAP</p>
                <p className="text-sm font-semibold text-violet-500">{data.vwap ? `$${data.vwap.toFixed(2)}` : '—'}</p>
              </div>
            </div>
          )}
          
          {/* RSI & Bollinger - Insider View Only */}
          {insiderView && (
            <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-border/30">
              <div>
                <p className="text-[10px] text-cyan-500 uppercase tracking-wide mb-1.5">RSI ({rsiPeriod})</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 bg-secondary rounded-full overflow-hidden">
                    <div 
                      className={cn(
                        "h-full rounded-full transition-all",
                        data.rsi > 70 ? "bg-destructive" : data.rsi < 30 ? "bg-success" : "bg-cyan-500"
                      )}
                      style={{ width: `${data.rsi || 0}%` }}
                    />
                  </div>
                  <span className={cn(
                    "text-sm font-semibold min-w-[24px] text-right",
                    data.rsi > 70 ? "text-destructive" : data.rsi < 30 ? "text-success" : "text-cyan-500"
                  )}>
                    {data.rsi?.toFixed(0) || '—'}
                  </span>
                </div>
              </div>
              <div>
                <p className="text-[10px] text-pink-500 uppercase tracking-wide mb-1.5">Bollinger</p>
                <div className="text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Upper</span>
                    <span className="text-pink-500 font-medium">{data.bbUpper ? `$${data.bbUpper.toFixed(2)}` : '—'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Lower</span>
                    <span className="text-pink-500 font-medium">{data.bbLower ? `$${data.bbLower.toFixed(2)}` : '—'}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
          
          {/* Range indicator */}
          <div className="mt-2 pt-2 border-t border-border/30">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground mb-1">
              <span>${data.low?.toFixed(2)}</span>
              <span>Day Range</span>
              <span>${data.high?.toFixed(2)}</span>
            </div>
            <div className="h-1.5 bg-secondary rounded-full relative overflow-hidden">
              <div 
                className="absolute inset-y-0 bg-gradient-to-r from-destructive/60 via-foreground/40 to-success/60 rounded-full"
                style={{
                  left: '0%',
                  right: '0%',
                }}
              />
              {data.high !== data.low && (
                <div 
                  className="absolute top-1/2 -translate-y-1/2 w-2 h-2 bg-foreground rounded-full border border-background shadow-sm"
                  style={{
                    left: `${((data.price - data.low) / (data.high - data.low)) * 100}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                />
              )}
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  if (!stockData && (isLoading || listing.isPending)) {
    return (
      <main className="r-page py-8">
        <div className="flex items-center justify-center h-96">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </main>
    );
  }

  if (!stockData) {
    return (
      <main className="r-page py-8">
        <Button variant="ghost" onClick={() => navigate("/markets")} className="mb-6">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back
        </Button>
        <div className="text-center py-12">
          <h1 className="r-page-title mb-2">Security data unavailable</h1>
          <p className="text-muted-foreground">Unable to find data for {symbol}</p>
          <Button onClick={() => navigate("/markets")} className="mt-4">
            Browse Markets
          </Button>
        </div>
      </main>
    );
  }

  return (
    <div className="relative overflow-hidden">

      {/* Ambient company logo backdrop */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center"
      >
        <img
          src={`https://assets.parqet.com/logos/symbol/${stockData.symbol}`}
          alt=""
          onError={(e) => ((e.currentTarget.style.display = "none"))}
          className="w-[80vmin] h-[80vmin] object-contain opacity-[0.04] blur-2xl select-none"
          draggable={false}
        />
        <div
          className={cn(
            "absolute inset-0",
            isPositive
              ? "bg-[radial-gradient(ellipse_at_center,hsl(var(--success)/0.08),transparent_60%)]"
              : "bg-[radial-gradient(ellipse_at_center,hsl(var(--destructive)/0.07),transparent_60%)]",
          )}
        />
      </div>

      <main className="r-page py-8 relative z-10">
        {/* Back Button */}
        <Button variant="ghost" onClick={() => navigate("/markets")} className="mb-6">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back
        </Button>

        {/* Stock Header */}
        <div className="glass-card p-6 mb-6">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className={cn(
                "relative w-16 h-16 rounded-xl flex items-center justify-center font-bold text-xl overflow-hidden ring-1 ring-border/50 shadow-lg",
                stockData.type === "crypto" ? "bg-primary/20 text-primary" :
                stockData.type === "etf" ? "bg-accent/20 text-accent-foreground" :
                "bg-secondary text-foreground"
              )}>
                <span className="absolute inset-0 flex items-center justify-center">
                  {stockData.symbol.slice(0, 2)}
                </span>
                <img
                  src={`https://assets.parqet.com/logos/symbol/${stockData.symbol}`}
                  alt=""
                  onError={(e) => ((e.currentTarget.style.display = "none"))}
                  className="relative w-full h-full object-contain p-2 bg-background/40 backdrop-blur-sm"
                  draggable={false}
                />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="r-page-title">{stockData.symbol}</h1>
                  <button
                    aria-label={isWatched(stockData.symbol) ? "Remove from watchlist" : "Add to watchlist"}
                    onClick={() => toggleWatch({ symbol: stockData.symbol, name: stockData.name, type: stockData.type })}
                    className="rounded-full p-1.5 transition-colors hover:bg-primary/10"
                  >
                    <Star className={cn("watch-star w-5 h-5", isWatched(stockData.symbol) && "active")} />
                  </button>
                  <span className={cn(
                    "text-xs px-2 py-1 rounded-full",
                    stockData.type === "crypto" ? "bg-primary/10 text-primary" :
                    stockData.type === "etf" ? "bg-accent/10 text-accent-foreground" :
                    "bg-secondary text-muted-foreground"
                  )}>
                    {(instrument ?? stockData.type).toUpperCase()}
                  </span>
                </div>
                <p className="text-muted-foreground">{stockData.name}</p>
              </div>
            </div>
            
            <div className="text-right">
              <p className="text-4xl font-bold text-foreground">{quote ? "$" + quote.price : isLoading ? "Loading…" : "Quote unavailable"}</p>
              {quote && <div className={cn(
                "inline-flex items-center gap-1 px-3 py-1 rounded-lg text-sm font-medium mt-2",
                isPositive ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
              )}>
                {isPositive ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                {isPositive ? "+" : ""}{stockData.change.toFixed(2)} ({isPositive ? "+" : ""}{stockData.changePercent.toFixed(2)}%)
              </div>}
            </div>
          </div>
        </div>

        <div className="glass-card p-3 sm:p-4 mb-6">
          <Suspense fallback={<div className="h-[280px] sm:h-[400px] animate-pulse rounded-lg bg-secondary/40" />}>
            <PriceChart data={historicalData} range={activeRange} onRangeChange={handleRangeChange} loading={isLoadingChart} error={histError} onRetry={() => fetchHistoricalData(activeRange)} asOf={histAsOf} />
          </Suspense>
        </div>

        {/* Valuation: every number comes from the valuation engine's ValuationResult */}
        {stockData.type === "stock" && !listing.isPending && symbol && (
          <div className="mb-6">
            <ValuationSection query={valuation} ticker={symbol.toUpperCase()} week52={stockDetails?.week52Low && stockDetails?.week52High ? { low: stockDetails.week52Low, high: stockDetails.week52High } : null} />
          </div>
        )}

        {instrument && (
          <div className="glass-card p-4 mb-6 text-sm text-muted-foreground">
            {instrument} pricing depends on the terms of this security. We show market data here and reserve company price targets for common shares.
          </div>
        )}

        {stockData.type === "etf" && (
          <div className="glass-card p-4 mb-6 text-sm text-muted-foreground">
            This ETF holds a portfolio. Company earnings multiples and individual stock price targets do not apply.
          </div>
        )}

        {/* Stock Stats */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="glass-card p-4">
            <p className="text-sm text-muted-foreground mb-1">Day Change</p>
            <p className={cn(
              "text-lg font-semibold",
              isPositive ? "text-success" : "text-destructive"
            )}>
              {quote ? (isPositive ? "+" : "") + stockData.changePercent.toFixed(2) + "%" : "—"}
            </p>
          </div>
          <div className="glass-card p-4">
            <p className="text-sm text-muted-foreground mb-1">52-Week High</p>
            <p className="text-lg font-semibold text-success">
              {stockDetails?.week52High ? `$${stockDetails.week52High.toFixed(2)}` : "—"}
            </p>
          </div>
          <div className="glass-card p-4">
            <p className="text-sm text-muted-foreground mb-1">52-Week Low</p>
            <p className="text-lg font-semibold text-destructive">
              {stockDetails?.week52Low ? `$${stockDetails.week52Low.toFixed(2)}` : "—"}
            </p>
          </div>
        </div>

        {/* 52-Week Range Visual */}
        {stockDetails && stockData.price !== "—" && (
          <div className="glass-card p-6 mb-6">
            <h3 className="text-lg font-semibold text-foreground mb-4">52-Week Range</h3>
            <div className="relative">
              <div className="flex justify-between text-sm text-muted-foreground mb-2">
                <span>${stockDetails.week52Low.toFixed(2)}</span>
                <span>${stockDetails.week52High.toFixed(2)}</span>
              </div>
              <div className="h-2 bg-secondary rounded-full relative">
                {(() => {
                  const price = parseFloat(stockData.price);
                  const range = stockDetails.week52High - stockDetails.week52Low;
                  const position = range > 0 ? ((price - stockDetails.week52Low) / range) * 100 : 50;
                  return (
                    <div 
                      className="absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-primary rounded-full border-2 border-background shadow-lg"
                      style={{ left: `calc(${Math.min(Math.max(position, 0), 100)}% - 8px)` }}
                    />
                  );
                })()}
              </div>
              <p className="text-center text-sm text-muted-foreground mt-2">
                Current: <span className="text-foreground font-medium">${stockData.price}</span>
              </p>
            </div>
          </div>
        )}

        {/* Why moved today */}
        <div className="glass-card p-6 mb-6">
          <div className="flex items-center gap-2 mb-3">
            <Newspaper className="w-5 h-5 text-primary" />
            <h3 className="text-lg font-semibold text-foreground">
              Why {stockData.symbol} moved today
            </h3>
            {whyMoved?.changePct != null && (
              <span className={cn(
                "ml-auto text-sm font-mono font-semibold",
                whyMoved.changePct >= 0 ? "text-success" : "text-destructive",
              )}>
                {whyMoved.changePct > 0 ? "+" : ""}{whyMoved.changePct.toFixed(2)}%
              </span>
            )}
          </div>
          {isLoadingWhy ? (
            <div className="flex items-center py-4">
              <Loader2 className="w-5 h-5 animate-spin text-primary mr-2" />
              <span className="text-sm text-muted-foreground">
                Reading today's headlines for {stockData.symbol}…
              </span>
            </div>
          ) : whyMoved ? (
            <div className="space-y-3">
              <p className="text-sm md:text-base text-foreground/90 leading-relaxed">
                {whyMoved.summary}
              </p>
              {whyMoved.headlines.length > 0 && (
                <div className="pt-2 border-t border-border/30">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
                    Recent headlines
                  </p>
                  <ul className="space-y-1.5">
                    {whyMoved.headlines.slice(0, 3).map((h, i) => (
                      <li key={i}>
                        <a
                          href={h.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-muted-foreground hover:text-foreground transition-colors flex items-start gap-1.5 group"
                        >
                          <ExternalLink className="w-3 h-3 mt-0.5 shrink-0 opacity-60 group-hover:opacity-100" />
                          <span className="line-clamp-2">
                            {h.title}
                            <span className="text-muted-foreground/60"> — {h.source}</span>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No move summary available right now.
            </p>
          )}
        </div>

        {/* Our Recommendation */}
        {stockData.type === "stock" && !listing.isPending && valuation.data?.fair_value != null && <div className="glass-card p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-foreground">AI analysis</h3>
          </div>
          {isLoadingAnalysis ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-primary mr-2" />
              <span className="text-muted-foreground">Analyzing {stockData.symbol}...</span>
            </div>
          ) : stockAnalysis && stockAnalysis.valuation_as_of === valuation.data.as_of ? (
            <AiAnalysis analysis={stockAnalysis} />
          ) : (
            <p className="text-muted-foreground text-center py-4">{analysisError ?? "Analysis unavailable"}</p>
          )}
        </div>}

        {/* Actions */}
        <div className="glass-card p-6">
          <h3 className="text-lg font-semibold text-foreground mb-4">Quick Actions</h3>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => navigate("/chat")}>
              Ask AI about {stockData.symbol}
            </Button>
            <Button variant="outline" onClick={() => navigate("/markets")}>
              <ExternalLink className="w-4 h-4 mr-2" />
              Browse More Stocks
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
};

// Remount on navigation so late quote and AI responses stay with their issuer.
export default function Stock() {
  const { symbol } = useParams<{ symbol: string }>();
  return <StockDetail key={symbol} />;
}
