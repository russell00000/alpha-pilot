import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Holding, PositionSignal } from '@/lib/portfolioAnalysis';

/* screener_view is granted SELECT to anon+authenticated and is security_invoker,
   so the browser can read it directly, and one `.in()` query covers the whole
   book. Used to fill in the sector Plaid does not return — not to generate
   buy/sell language, which belongs to the valuation engine on the stock page. */
export default function useHoldingsSignals(holdings: Holding[]) {
  const [signals, setSignals] = useState<Map<string, PositionSignal>>(new Map());
  const [loading, setLoading] = useState(false);
  const seen = useRef<string>('');

  const symbols = useMemo(() => {
    const unique = new Set(
      holdings
        .map((h) => h.symbol?.toUpperCase().trim())
        .filter((s): s is string => !!s && s !== 'CASH' && s !== 'UNKNOWN'),
    );
    return [...unique].sort();
  }, [holdings]);

  const key = symbols.join(',');

  useEffect(() => {
    if (!symbols.length) {
      setSignals(new Map());
      return;
    }
    if (seen.current === key) return;
    seen.current = key;

    let cancelled = false;
    setLoading(true);
    (async () => {
      const { data, error } = await supabase
        .from('screener_view')
        .select(
          'symbol, asset_type, sector, combined_score, fundamental_score, pe_ratio, sector_avg_pe, price, sma_200',
        )
        .in('symbol', symbols);

      if (cancelled) return;
      if (error) {
        /* Non-fatal: the page still renders in full; holdings simply keep
           whatever sector their brokerage supplied (often none). */
        console.error('Failed to load screener signals', error);
        setSignals(new Map());
      } else {
        const map = new Map<string, PositionSignal>();
        for (const row of data ?? []) {
          if (row.symbol) map.set(row.symbol.toUpperCase(), row as PositionSignal);
        }
        setSignals(map);
      }
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [key, symbols]);

  return { signals, loading, coverage: symbols.length ? signals.size / symbols.length : 1 };
}
