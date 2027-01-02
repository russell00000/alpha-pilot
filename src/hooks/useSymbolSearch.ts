import { securityType, type AssetKind } from "@/lib/securityType";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface SymbolSearchResult {
  symbol: string;
  name: string;
  type: AssetKind | "index" | "future" | "currency";
  exchange?: string | null;
}

// Hits Yahoo Finance's symbol search via the market-data edge function.
// Lets us reach effectively every listed security, not just the static list.
export function useSymbolSearch(query: string, minLength = 1, debounceMs = 200) {
  const [results, setResults] = useState<SymbolSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const myReq = ++reqIdRef.current;
    if (q.length < minLength) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const { data, error } = await supabase.functions.invoke("market-data", {
          body: { symbolSearch: q },
        });
        if (myReq !== reqIdRef.current) return; // stale
        const remote: SymbolSearchResult[] = !error && Array.isArray(data?.data) ? data.data : [];
        const exact = q.toUpperCase();
        const symbols = [...new Set([exact,...remote.map(r=>r.symbol)].filter(s=>s && /^[A-Z0-9.-]{1,15}$/.test(s)))];
        if (!symbols.length) { setResults(remote); return; }
        const { data: listings } = await supabase.from("securities_universe")
          .select("symbol,name,asset_type").eq("is_active",true).in("symbol",symbols);
        if (myReq !== reqIdRef.current) return;
        const matches = new Map((listings ?? []).map(r=>[r.symbol,r]));
        const results = remote.map(r=>{
          const type = securityType(r.symbol,matches.get(r.symbol)?.asset_type);
          return type && r.type === "stock" ? {...r,type} : r;
        });
        const listing = matches.get(exact);
        const kind = listing && securityType(exact,listing.asset_type);
        if (listing && kind && !results.some(r=>r.symbol===exact))
          results.unshift({symbol:exact,name:listing.name,type:kind});
        setResults(results);
      } catch {
        if (myReq === reqIdRef.current) setResults([]);
      } finally {
        if (myReq === reqIdRef.current) setLoading(false);
      }
    }, debounceMs);

    return () => clearTimeout(t);
  }, [query, minLength, debounceMs]);

  return { results, loading };
}