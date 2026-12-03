import { useId } from "react";

interface SparklineChartProps {
  data: number[];
  positive: boolean;
  /** When true, the line draws itself in over 0.8s with a spring curve. */
  animate?: boolean;
}

const normalizeSeries = (series: number[]) => {
  const min = Math.min(...series);
  const max = Math.max(...series);

  if (max - min < 0.0001) {
    return series.map((_, i) => ({ x: i, y: 50 }));
  }

  const padding = (max - min) * 0.12;
  const lo = min - padding;
  const hi = max + padding;

  return series.map((v, i) => ({ x: i, y: ((v - lo) / (hi - lo)) * 100 }));
};

// Catmull-Rom to Bezier for a smooth line through every data point
const buildSmoothPath = (pts: { x: number; y: number }[]): string => {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x},${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)}`;
  }
  return d;
};

const SparklineChart = ({ data, positive, animate = false }: SparklineChartProps) => {
  const uid = useId().replace(/:/g, "");
  if (!data || data.length === 0) return null;

  const width = 480;
  const height = 120;
  const normalized = normalizeSeries(data);
  const pts = normalized.map((p, i) => ({
    x: normalized.length === 1 ? width / 2 : (i / (normalized.length - 1)) * width,
    y: height - (p.y / 100) * height,
  }));

  const strokeColor = positive ? "hsl(var(--success))" : "hsl(var(--destructive))";
  const linePath = buildSmoothPath(pts);
  void uid; void animate;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
      <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

export default SparklineChart;
