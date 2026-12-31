-- Apply immediately before deploying validate-stock, valuation and market-news. Requires
-- pg_cron seconds support. Named schedules replace the prior minute job.
alter table public.target_checks
  add column if not exists material_at timestamptz,
  add column if not exists priority_run boolean not null default false;
create index if not exists target_checks_recent on public.target_checks(attempted_at desc nulls last);

create or replace function public.record_target_news(events jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  with signals as (
    select symbol,max(event_at) as latest from jsonb_to_recordset(events)
      as e(symbol text,event_at timestamptz)
    where event_at between now()-interval '24 hours' and now() group by symbol
  )
  update public.target_checks q set material_at=s.latest
  from signals s where replace(q.symbol,'.','-')=s.symbol
    and (q.material_at is null or q.material_at<s.latest)
    and (q.attempted_at is null or q.attempted_at<s.latest);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.record_target_news(jsonb) from public,anon,authenticated;
grant execute on function public.record_target_news(jsonb) to service_role;

create or replace function public.dispatch_target_check() returns void
language plpgsql security invoker set search_path='' as $$
declare sym text; token uuid := gen_random_uuid(); last_priority boolean; urgent boolean;
begin
  if not pg_try_advisory_xact_lock(9562315) then return; end if;
  -- One in flight. Stop for two minutes on throttle, then halve pace for an hour.
  if exists(select 1 from public.target_checks where attempted_at>now()-interval '29 seconds'
        or (status in ('running','dispatched') and due_at>now())
        or (status='rate_limited' and completed_at>now()-interval '2 minutes')) then return; end if;
  if exists(select 1 from public.target_checks where status='rate_limited' and completed_at>now()-interval '1 hour')
    and exists(select 1 from public.target_checks where attempted_at>now()-interval '59 seconds') then return; end if;
  select priority_run into last_priority from public.target_checks
    order by attempted_at desc nulls last limit 1;
  -- After an urgent job prefer the oldest routine item. Never delay an
  -- already-due check just because that company was also in the news.
  select q.symbol, p.fresh into sym,urgent from public.target_checks q
  join public.securities_universe s using(symbol)
  cross join lateral (select coalesce(q.material_at>now()-interval '24 hours'
    and ((q.priority_run and q.due_at<=now() and q.status in
      ('budget_wait','rate_limited','provider_error','transport_error','cache_error','running','dispatched'))
      or q.attempted_at is null or (q.material_at>q.attempted_at
      and q.attempted_at<=now()-interval '30 minutes')),false) as fresh) p
  where s.is_active and s.asset_type='stock' and (q.due_at<=now() or p.fresh)
  order by case when last_priority then q.due_at<=now() else p.fresh end desc,
     case when not coalesce(last_priority,false) and p.fresh then q.material_at end desc nulls last,
     q.attempted_at nulls first, (q.sample_mean is not null) desc,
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
select cron.schedule('target-audit','30 seconds','select public.dispatch_target_check()');
select cron.schedule('target-material-news','*/10 * * * *',
  $job$select net.http_post(url:='https://mjnvjedokqxykhdwqpxl.supabase.co/functions/v1/market-news',
    headers:='{"Content-Type":"application/json"}'::jsonb,body:='{}'::jsonb,timeout_milliseconds:=20000)$job$);
