-- lovable-cron-fallback-reviewed: owner-approved rate-limited audit queue; one dispatch per minute paces the market-data provider limit across ~6,000 stocks, and each run exits immediately when nothing is due
-- Apply only after validate-stock is deployed. No long-lived secrets in pg_cron.
create function public.dispatch_target_check() returns void
language plpgsql security invoker set search_path='' as $$
declare sym text; token uuid := gen_random_uuid();
begin
  if not pg_try_advisory_xact_lock(9562315) then return; end if;
  if exists(select 1 from public.target_checks where attempted_at>now()-interval '59 seconds'
        or (status in ('running','dispatched') and due_at>now())
        or (status='rate_limited' and completed_at>now()-interval '2 minutes')) then return; end if;
  select q.symbol into sym from public.target_checks q
  join public.securities_universe s using(symbol)
  where s.is_active and s.asset_type='stock' and q.due_at<=now()
  order by q.attempted_at nulls first, (q.sample_mean is not null) desc,
     (q.symbol in ('AAPL','MSFT','NVDA')) desc,q.symbol
  limit 1 for update of q skip locked;
  if sym is null then return; end if;
  update public.target_checks set ticket=token,lease=null,attempted_at=now(),
    attempts=attempts+1,status='dispatched',http_status=null,due_at=now()+interval '3 minutes'
    where symbol=sym;
  perform net.http_post(url:='https://mjnvjedokqxykhdwqpxl.supabase.co/functions/v1/validate-stock',
    headers:=jsonb_build_object('Content-Type','application/json','x-validation-ticket',token::text),
    body:='{}'::jsonb,timeout_milliseconds:=110000);
end $$;
revoke all on function public.dispatch_target_check() from public,anon,authenticated;
select cron.schedule('target-enroll','10 6 * * *',
  $job$insert into public.target_checks(symbol)
    select symbol from public.securities_universe where is_active and asset_type='stock'
    on conflict(symbol) do nothing$job$);
select cron.schedule('target-audit','* * * * *','select public.dispatch_target_check()');