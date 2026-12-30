-- Operator step only after budget migration, worker deployment and smoke tests.
-- Run as the existing cron owner. Never install a second dispatcher.
create or replace function public.dispatch_target_check() returns void
language plpgsql security invoker set search_path='' as $$
declare sym text; token uuid := gen_random_uuid(); last_priority boolean; urgent boolean;
begin
  if not pg_try_advisory_xact_lock(9562315) then return; end if;
  -- At most three leased jobs and one start per tick. Leave enough room
  -- for a normal valuation before starting. Every upstream call is gated too.
  if (select count(*) from public.target_checks where status in ('running','dispatched') and due_at>now())>=3
    or (select count(*) from public.validation_calls where feed='market' and requested>now()-interval '61 seconds')>40
    or (select count(*) from public.validation_calls where feed='estimates' and requested>now()-interval '61 seconds')>25
    or (select count(*) from public.validation_calls where feed='chart' and requested>now()-interval '61 seconds')>25
    then return; end if;
  if exists(select 1 from public.target_checks where attempted_at>now()-interval '11 seconds'
        or (status='rate_limited' and completed_at>now()-interval '2 minutes')) then return; end if;
  if exists(select 1 from public.target_checks where status='rate_limited' and completed_at>now()-interval '1 hour')
    and exists(select 1 from public.target_checks where attempted_at>now()-interval '59 seconds') then return; end if;
  -- When routine work is due, at most one of seven starts jumps the queue.
  select coalesce(bool_or(priority_run),false) into last_priority from (
    select priority_run from public.target_checks where attempted_at is not null
      order by attempted_at desc limit 6
  ) recent;
  select q.symbol, p.fresh into sym,urgent from public.target_checks q
  join public.securities_universe s using(symbol)
  cross join lateral (select coalesce(q.material_at>now()-interval '24 hours'
    and (q.attempted_at is null or (q.material_at>q.attempted_at
      and q.attempted_at<=now()-interval '30 minutes')),false) as fresh) p
  where s.is_active and s.asset_type='stock' and (q.due_at<=now() or p.fresh)
    and not (q.status in ('running','dispatched') and q.due_at>now())
  order by case when last_priority then q.due_at<=now() else p.fresh end desc,
     case when not coalesce(last_priority,false) and p.fresh then q.material_at end desc nulls last,
     q.due_at, q.attempted_at nulls first, (q.sample_mean is not null) desc,
     (q.symbol in ('AAPL','MSFT','NVDA')) desc,q.symbol
  limit 1 for update of q skip locked;
  if sym is null then return; end if;
  update public.target_checks set ticket=token,lease=null,attempted_at=now(),priority_run=urgent,
    attempts=attempts+1,status='dispatched',http_status=null,due_at=now()+interval '3 minutes'
    where symbol=sym;
  perform net.http_post(url:='https://mjnvjedokqxykhdwqpxl.supabase.co/functions/v1/validate-stock',
    headers:=jsonb_build_object('Content-Type','application/json','x-validation-ticket',token::text),
    body:='{}'::jsonb,timeout_milliseconds:=110000);
end $$;
revoke all on function public.dispatch_target_check() from public,anon,authenticated;
select cron.schedule('target-audit','11 seconds','select public.dispatch_target_check()');
