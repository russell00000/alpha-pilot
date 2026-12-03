import { useEffect, useMemo, useRef, useState } from "react";
import { AreaSeries, ColorType, CrosshairMode, LineType, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { cn } from "@/lib/utils";
import { PRICE_RANGES } from "./priceRanges";

export interface PricePoint { date: string; price: number }

interface Props {
  data: PricePoint[];
  range: string;
  onRangeChange: (range: string) => void;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  asOf: Date | null;
}

const POS = "#22D3EE";
const NEG = "#F0616D";
const rgba = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
const money = (v: number) => `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (v: number, pct: number) => `${v >= 0 ? "+" : "−"}${money(Math.abs(v))} (${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%)`;

interface Tip { x: number; y: number; time: number; price: number }

export default function PriceChart({ data, range, onRangeChange, loading, error, onRetry, asOf }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  // Dedupe/sort to strictly increasing seconds, as the library requires.
  const points = useMemo(() => {
    const out: { time: UTCTimestamp; value: number }[] = [];
    for (const p of data) {
      const t = Math.floor(new Date(p.date).getTime() / 1000);
      if (!Number.isFinite(t) || !Number.isFinite(p.price)) continue;
      if (out.length && t <= out[out.length - 1].time) continue;
      out.push({ time: t as UTCTimestamp, value: p.price });
    }
    return out;
  }, [data]);
  const start = points[0]?.value ?? 0;
  const last = points[points.length - 1]?.value ?? 0;
  const change = last - start;
  const changePct = start ? (change / start) * 100 : 0;
  const negative = change < 0;
  const intraday = range === "1D" || range === "1W";

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8B95A7", fontFamily: "Inter, system-ui, sans-serif", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "rgba(255,255,255,0.05)" }, horzLines: { color: "rgba(255,255,255,0.05)" } },
      rightPriceScale: { borderColor: "rgba(255,255,255,0.08)", scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderColor: "rgba(255,255,255,0.08)", timeVisible: true, secondsVisible: false },
      crosshair: { mode: CrosshairMode.Magnet, vertLine: { color: "rgba(230,234,242,0.35)", labelVisible: false }, horzLine: { color: "rgba(230,234,242,0.25)", labelBackgroundColor: "#1A2436" } },
      handleScroll: false,
      handleScale: false,
      kineticScroll: { touch: false, mouse: false },
    });
    const series = chart.addSeries(AreaSeries, { lineWidth: 2, lineType: LineType.Simple, priceLineVisible: false, lastValueVisible: true, crosshairMarkerRadius: 4 });
    chart.subscribeCrosshairMove((param) => {
      const d = param.seriesData.get(series) as { value?: number } | undefined;
      if (!param.point || param.time === undefined || d?.value === undefined) { setTip(null); return; }
      setTip({ x: param.point.x, y: param.point.y, time: param.time as number, price: d.value });
    });
    chartRef.current = chart; seriesRef.current = series;
    return () => { chart.remove(); chartRef.current = null; seriesRef.current = null; };
  }, []);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    const color = negative ? NEG : POS;
    series.applyOptions({ lineColor: color, topColor: rgba(color, 0.28), bottomColor: rgba(color, 0), crosshairMarkerBackgroundColor: color });
    series.setData(points);
    chartRef.current?.timeScale().fitContent();
    setTip(null);
  }, [points, negative]);

  const tipDate = tip ? new Date(tip.time * 1000).toLocaleString(undefined, intraday ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" }) : "";
  const width = wrapRef.current?.clientWidth ?? 0;
  const showData = !loading && !error && points.length > 1;

  return (
    <section aria-label="Price chart" className="tabular-nums">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Chart range" className="inline-flex rounded-lg border border-border bg-secondary/40 p-0.5">
          {PRICE_RANGES.map(r => (
            <button key={r.id} type="button" aria-pressed={range === r.id} onClick={() => onRangeChange(r.id)}
              className={cn("min-w-[44px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors", range === r.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {r.label}
            </button>
          ))}
        </div>
        {showData && <span className={cn("text-sm font-medium", negative ? "text-destructive" : "text-success")}>{signed(change, changePct)}</span>}
      </div>

      <div className="relative h-[240px] w-full sm:h-[360px]">
        <div ref={wrapRef} className={cn("absolute inset-0 transition-opacity duration-300", showData ? "opacity-100" : "opacity-0")} style={{ touchAction: "pan-y" }} />
        {loading && <div data-testid="price-chart-skeleton" className="absolute inset-0 animate-pulse rounded-lg bg-secondary/40" />}
        {!loading && (error || points.length < 2) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-lg border border-border">
            <p className="text-sm text-muted-foreground">Price history unavailable</p>
            <button type="button" onClick={onRetry} className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary">Retry</button>
          </div>
        )}
        {showData && tip && (
          <div role="tooltip" className="pointer-events-none absolute z-10 rounded-lg border border-white/10 bg-[rgba(11,18,32,0.72)] px-3 py-2 text-xs shadow-lg backdrop-blur-md"
            style={{ left: Math.min(Math.max(tip.x + 12, 0), Math.max(width - 170, 0)), top: Math.max(tip.y - 70, 4) }}>
            <div className="text-muted-foreground">{tipDate}</div>
            <div className="text-sm font-semibold text-foreground">{money(tip.price)}</div>
            <div className={tip.price - start < 0 ? "text-destructive" : "text-success"}>{signed(tip.price - start, start ? ((tip.price - start) / start) * 100 : 0)}</div>
          </div>
        )}
      </div>
      {asOf && showData && <p className="mt-2 text-xs text-muted-foreground">as of {asOf.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · delayed</p>}
    </section>
  );
}
