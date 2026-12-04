import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { fmtPerShare } from "@/lib/format";

/** Large-cap valuations held for review. Approving publishes the verdict (RLS: admins only). */
export default function ValuationReviews() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["valuation-reviews"],
    queryFn: async () => {
      const { data, error } = await supabase.from("valuation_reviews").select("*").order("flagged_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const approve = async (ticker: string, fair_value: number | null) => {
    const { error } = await supabase.from("valuation_reviews").update({ status: "approved", approved_fair_value: fair_value, approved_by: user?.id ?? null, approved_at: new Date().toISOString() }).eq("ticker", ticker);
    if (!error) { qc.invalidateQueries({ queryKey: ["valuation-reviews"] }); qc.invalidateQueries({ queryKey: ["valuation", ticker] }); }
  };
  if (q.isLoading) return <p className="mt-4 text-sm text-muted-foreground">Loading reviews…</p>;
  if (q.isError) return <p className="mt-4 text-sm text-muted-foreground">Couldn't load reviews.</p>;
  if (!q.data?.length) return <p className="mt-4 text-sm text-muted-foreground">No valuations are waiting for review.</p>;
  return (
    <ul className="mt-4 divide-y divide-border rounded-lg border border-border bg-card">
      {q.data.map((r) => (
        <li key={r.ticker} className="flex flex-wrap items-center gap-3 p-4 text-sm">
          <Link to={`/stock/${r.ticker}`} className="font-semibold text-primary hover:underline">{r.ticker}</Link>
          <span className="tabular-nums text-muted-foreground">Fair {fmtPerShare(r.fair_value)} · price {fmtPerShare(r.price)}</span>
          <span className="min-w-0 flex-1 text-muted-foreground">{r.reason}</span>
          {r.status === "approved"
            ? <span className="text-xs text-success">Approved</span>
            : <Button size="sm" onClick={() => approve(r.ticker, r.fair_value)}>Approve</Button>}
        </li>
      ))}
    </ul>
  );
}
