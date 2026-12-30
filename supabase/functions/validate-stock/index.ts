import { createClient } from "npm:@supabase/supabase-js@2";
import { validationStatus } from "./check.ts";

// A short-lived single-use ticket is the only accepted input. Never return model data.
Deno.serve(async req => {
  const stop = (status: number) => new Response(null, { status });
  if (req.method !== "POST") return stop(405);
  const ticket = req.headers.get("x-validation-ticket");
  if (!ticket || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(ticket)) return stop(401);
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return stop(503);
  const db = createClient(url,key,{auth:{persistSession:false}});
  const lease = crypto.randomUUID();
  const {data: job,error} = await db.from("target_checks").update({ticket:null,lease,status:"running"})
    .eq("ticket",ticket).eq("status","dispatched").gt("due_at",new Date().toISOString())
    .select("symbol,priority_run").maybeSingle();
  if (error || !job) return stop(error ? 503 : 401);
  let status = "transport_error", code = 0;
  try {
    const res = await fetch(url+"/functions/v1/valuation",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(95000),
      headers:{Authorization:"Bearer "+key,"x-vantage-internal":key,"Content-Type":"application/json"},
      body:JSON.stringify({ticker:job.symbol,refresh:job.priority_run === true})
    });
    code = res.status;
    // Some gateways return plain text or HTML on throttling. Keep the HTTP status.
    const v = await res.json().catch(() => null);
    status = !res.ok ? (code===429 || /busy/i.test(v?.error) ? "rate_limited" : "provider_error")
      : v ? validationStatus(job.symbol,v) : "provider_error";
    if(status==="evaluated"){
      const {data} = await db.from("valuations").select("ticker").eq("ticker",v.ticker).eq("as_of",v.as_of).maybeSingle();
      if(!data) status="cache_error";
    }
  } catch { /* retry without logging service credentials */ }
  const failed = !["held","no_peer_target","evaluated"].includes(status);
  const write = await db.from("target_checks").update({status,http_status:code,lease:null,
    completed_at:new Date().toISOString(),due_at:new Date(Date.now()+(failed?6:24)*3600000).toISOString()
  }).eq("symbol",job.symbol).eq("lease",lease);
  return stop(write.error ? 503 : 204);
});
