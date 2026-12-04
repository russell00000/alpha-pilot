import { useState } from "react";
import { Link } from "react-router-dom";
import Header from "@/components/Header";
import DcfPanel from "@/components/markets/DcfPanel";
import ManualDcfPanel from "@/components/markets/ManualDcfPanel";
import ValuationReviews from "@/components/admin/ValuationReviews";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { useIsAdmin } from "@/hooks/useIsAdmin";

/** Admin-only engine testing tools. The edge function enforces admin too; this guard only hides the page. */
export default function AdminModel() {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, loading } = useIsAdmin();
  const [ticker, setTicker] = useState("");
  const valid = /^[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*$/.test(ticker.trim());
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="container max-w-6xl px-4 py-8 md:px-6">
        <h1>Model tools</h1>
        <p className="mt-1 text-sm text-muted-foreground">Admin-only tools for testing the valuation engine: company DCF and the manual model (Tests A–E).</p>
        {authLoading || loading ? <Skeleton className="mt-6 h-40 w-full" /> : !user || !isAdmin ? (
          <div className="mt-6 rounded-lg border border-border bg-card p-6 text-sm">
            <p className="text-foreground">This page is available to admins only.</p>
            <Link to={user ? "/markets" : "/auth"} className="mt-2 inline-block text-primary hover:underline">{user ? "Back to Markets" : "Sign in"}</Link>
          </div>
        ) : (
          <Tabs defaultValue="company" className="mt-6">
            <TabsList aria-label="DCF model type">
              <TabsTrigger value="company">Company DCF</TabsTrigger>
              <TabsTrigger value="manual">Manual model</TabsTrigger>
              <TabsTrigger value="reviews">Valuation reviews</TabsTrigger>
            </TabsList>
            <TabsContent value="company">
              <Input aria-label="Ticker" placeholder="Ticker, e.g. AAPL" value={ticker} onChange={(e) => setTicker(e.target.value)} className="mt-3 max-w-xs" />
              <DcfPanel ticker={valid ? ticker.trim().toUpperCase() : ""} />
            </TabsContent>
            <TabsContent value="manual"><ManualDcfPanel /></TabsContent>
            <TabsContent value="reviews"><ValuationReviews /></TabsContent>
          </Tabs>
        )}
      </main>
    </div>
  );
}
