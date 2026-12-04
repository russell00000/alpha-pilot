// Reads the engine's ValuationResult through the `valuation` edge function (the single source of fair value).
// deno-lint-ignore no-explicit-any
export async function fetchValuation(ticker: string, authorization: string): Promise<Record<string, any> | null> {
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !authorization.startsWith("Bearer ")) { console.warn("valuation fetch skipped: no user authorization"); return null; }
  try {
    const r = await fetch(`${url}/functions/v1/valuation`, { method: "POST",
      headers: { Authorization: authorization, apikey: anon, "x-vantage-internal": service, "Content-Type": "application/json" }, body: JSON.stringify({ ticker }) });
    if (!r.ok) { console.warn(`valuation ${ticker}: HTTP ${r.status}`); await r.body?.cancel(); return null; }
    const v = await r.json();
    // Results held for admin review are never cited by AI text.
    if (v?.review?.required && v.review.status !== "approved") return null;
    return v && typeof v === "object" && "verdict" in v ? v : null;
  } catch (e) { console.warn(`valuation ${ticker}: ${(e as Error).message}`); return null; }
}
