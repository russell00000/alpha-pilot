import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type MarketVerdict = { verdict: string; upside: number | null; fair_value?: number | null; price?: number | null; as_of?: string };

/** Cached engine verdict + upside per ticker (from the screener's verdict-only mode); empty when none are cached. */
export function useMarketVerdicts(): Record<string, MarketVerdict> {
  const q = useQuery({
    queryKey: ["market-verdicts"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("screener", { body: { verdicts_only: true } });
      if (error || !data?.valuations) return {};
      return data.valuations as Record<string, MarketVerdict>;
    },
  });
  return q.data ?? {};
}
