import { positionRecs, type Holding } from '@/lib/portfolioAnalysis';
import { Sparkles, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Link } from 'react-router-dom';

const fmtPct = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;

const ICONS = {
  Concentrated: TrendingUp,
  'Very small': TrendingDown,
  'Core size': Minus,
  'In range': Minus,
};
const TONES: Record<string, string> = {
  Concentrated: 'text-warning bg-warning/10 border-warning/20',
  'Very small': 'text-muted-foreground bg-secondary/40 border-border/40',
  'Core size': 'text-primary bg-primary/10 border-primary/20',
  'In range': 'text-muted-foreground bg-secondary/40 border-border/40',
};

const AIRecommendations = ({ holdings }: { holdings: Holding[] }) => {
  const recs = positionRecs(holdings);
  return (
    <div className="luxe-glass rounded-3xl p-6">
      <div className="flex items-center gap-2 mb-1">
        <Sparkles className="w-4 h-4 text-primary" />
        <h3 className="text-base font-semibold">Position sizing</h3>
      </div>
      <p className="text-xs text-muted-foreground mb-5">How large each position is relative to your portfolio. For whether a stock looks undervalued or overvalued, open its stock page.</p>

      <div className="space-y-2">
        {recs.map((r) => {
          const Icon = ICONS[r.action];
          return (
            <Link
              key={r.symbol}
              to={`/stock/${encodeURIComponent(r.symbol)}`}
              className="block rounded-2xl border border-border/40 bg-background/30 p-4 hover:bg-secondary/30 transition-colors group"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-secondary/50 border border-border/40 flex items-center justify-center flex-shrink-0">
                  <span className="text-[11px] font-mono font-semibold">{r.symbol.slice(0, 4)}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm truncate">{r.symbol}</span>
                    {r.name && <span className="text-xs text-muted-foreground truncate">· {r.name}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 leading-relaxed line-clamp-2">{r.reason}</div>
                </div>
                <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                  <span className={cn('inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border', TONES[r.action])}>
                    <Icon className="w-3 h-3" /> {r.action}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">{fmtPct(r.weight)}</span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export default AIRecommendations;