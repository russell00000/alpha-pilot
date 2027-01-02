-- Operator step only after budget migration, worker deployment and smoke tests.
-- Run as the existing cron owner. Never install a second dispatcher.
-- Reapplying this script also rolls back the optional cold-start ordering.
alter table public.target_checks add column if not exists cold_position bigint;
update public.target_checks set cold_position=null where cold_position is not null;
create index if not exists validation_active_leases on public.target_checks(due_at)
  where status in ('running','dispatched');
create index if not exists validation_last_throttle on public.target_checks(completed_at)
  where status='rate_limited';
create or replace function public.dispatch_target_check() returns void
language plpgsql security invoker set search_path='' as $$
declare sym text; token uuid := gen_random_uuid(); last_priority boolean; urgent boolean; low_room boolean;
begin
  if not pg_try_advisory_xact_lock(9562315) then return; end if;
  -- The recent-attempt index lets most short polls return immediately.
  -- At two-second polling this allows a start every fourth tick with
  -- half a second of scheduling tolerance. Never relax the feed budgets.
  if exists(select 1 from public.target_checks where attempted_at>now()-interval '7.5 seconds')
    then return; end if;
  -- At most three leased jobs. Leave enough room
  -- for a normal valuation before starting. Every upstream call is gated too.
  if (select count(*) from public.target_checks where status in ('running','dispatched') and due_at>now())>=3
    or (select count(*) from public.validation_calls where feed='market' and requested>now()-interval '61 seconds')>38
    or (select count(*) from public.validation_calls where feed='estimates' and requested>now()-interval '61 seconds')>25
    or (select count(*) from public.validation_calls where feed='chart' and requested>now()-interval '61 seconds')>25
    then return; end if;
  if exists(select 1 from public.target_checks where status='rate_limited' and completed_at>now()-interval '2 minutes') then return; end if;
  if exists(select 1 from public.target_checks where status='rate_limited' and completed_at>now()-interval '1 hour')
    and exists(select 1 from public.target_checks where attempted_at>now()-interval '59 seconds') then return; end if;
  -- Leave room for larger news jobs. If fewer than 16/8/9 calls remain,
  -- do routine work until 11 routine starts, then reserve the next slot.
  low_room := (select count(*) from public.validation_calls where feed='market' and requested>now()-interval '61 seconds')>32
    or (select count(*) from public.validation_calls where feed='estimates' and requested>now()-interval '61 seconds')>22
    or (select count(*) from public.validation_calls where feed='chart' and requested>now()-interval '61 seconds')>21;
  select coalesce(bool_or(priority_run),false) into last_priority from (
    select priority_run from public.target_checks where attempted_at is not null
      order by attempted_at desc limit (case when low_room then 11 else 6 end)
  ) recent;
  select q.symbol, p.fresh into sym,urgent from public.target_checks q
  join public.securities_universe s using(symbol)
  left join public.fundamentals f on f.symbol=q.symbol
  left join public.technicals t on t.symbol=q.symbol
  cross join lateral (select coalesce(q.material_at>now()-interval '24 hours'
    and ((q.priority_run and q.due_at<=now() and q.status in
      ('budget_wait','rate_limited','provider_error','transport_error','cache_error','running','dispatched'))
      or q.attempted_at is null or (q.material_at>q.attempted_at
      and q.attempted_at<=now()-interval '30 minutes')),false) as fresh) p
  where s.is_active and s.asset_type='stock' and (q.due_at<=now() or p.fresh)
    and not (q.status in ('running','dispatched') and q.due_at>now())
  order by case when last_priority then q.due_at<=now() else p.fresh end desc,
     -- Keep a budget-deferred news check ahead of new arrivals in its
     -- priority slot. Break ties by the oldest material event.
     case when not last_priority and p.fresh then
       case when q.priority_run and q.status='budget_wait' then 0 else 1 end
     end asc nulls last,
     case when not last_priority and p.fresh then q.material_at end asc nulls last,
     -- Keep older deadlines first. Within a cohort process comparable stocks
     -- together so their candidate inputs can be shared across isolates.
     date_trunc('hour',q.due_at), (q.sample_mean is not null) desc,
     (q.symbol in ('AAPL','MSFT','NVDA')) desc, q.cold_position nulls last, f.sector nulls last, t.market_cap desc nulls last, q.due_at, q.symbol
  limit 1 for update of q skip locked;
  if sym is null or (urgent and low_room and not last_priority) then return; end if;
  update public.target_checks set ticket=token,lease=null,attempted_at=now(),priority_run=urgent,
    attempts=attempts+1,status='dispatched',http_status=null,due_at=now()+interval '3 minutes'
    where symbol=sym;
  perform net.http_post(url:='https://mjnvjedokqxykhdwqpxl.supabase.co/functions/v1/validate-stock',
    headers:=jsonb_build_object('Content-Type','application/json','x-validation-ticket',token::text),
    body:='{}'::jsonb,timeout_milliseconds:=110000);
end $$;
revoke all on function public.dispatch_target_check() from public,anon,authenticated;
select cron.schedule('target-audit','9 seconds','select public.dispatch_target_check()');
