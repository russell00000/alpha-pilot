-- Let the valuation queue run several checks at once, because it is latency-bound.
--
-- validate-stock reschedules a successful check 22 hours out, so 3,312 active stocks
-- need 3,613 checks a day. The dispatcher allowed exactly ONE check in flight at a time,
-- and a single check is slow: validate-stock gives the valuation up to 95 seconds
-- (AbortSignal.timeout(95000)) and pg_cron's http_post waits up to 110. Measured against
-- the live cache, completed valuations were arriving about one every three minutes --
-- roughly 480 a day, against demand of 3,613. A full pass would take about a week.
--
-- That is a concurrency problem, not a rate problem. Six upstream calls per valuation
-- (three Finnhub, two Yahoo, one Treasury/ERP) against a 60-per-minute Finnhub limit
-- means the provider was never the constraint; the queue simply sat idle waiting for one
-- slow HTTP call to come back.
--
-- So: up to six checks in flight, still dispatched one per tick. With pg_cron firing
-- every 10 seconds, the queue fills to six over the first minute and then completes one
-- roughly every 17 seconds -- about 5,200 a day, comfortable headroom over demand, and a
-- full pass in about 15 hours. Dispatching one at a time rather than a batch keeps the
-- upstream load smooth: six concurrent valuations spread over ~100 seconds is about 22
-- Finnhub calls a minute, still well inside the limit.
--
-- The safety properties are unchanged. The advisory lock still serialises dispatch, so
-- two ticks cannot pick the same symbol; `for update ... skip locked` still guards the
-- row. A 429 still stops all new dispatch for two minutes, which now also drains the
-- in-flight set, and the hour of reduced pace after a throttle still applies.
create or replace function public.dispatch_target_check() returns void
language plpgsql security invoker set search_path='' as $$
declare sym text; token uuid := gen_random_uuid(); last_priority boolean; urgent boolean;
  in_flight integer; concurrency constant integer := 6;
begin
  if not pg_try_advisory_xact_lock(9562315) then return; end if;
  -- Back off hard on provider throttling: nothing new starts for two minutes after a 429,
  -- which lets the in-flight set drain, and pace stays reduced for an hour after that.
  if exists(select 1 from public.target_checks
        where status='rate_limited' and completed_at>now()-interval '2 minutes') then return; end if;
  if exists(select 1 from public.target_checks where status='rate_limited' and completed_at>now()-interval '1 hour')
    and exists(select 1 from public.target_checks where attempted_at>now()-interval '59 seconds') then return; end if;
  -- Space dispatches out, and cap how many may be outstanding.
  if exists(select 1 from public.target_checks where attempted_at>now()-interval '9 seconds') then return; end if;
  select count(*) into in_flight from public.target_checks
    where status in ('running','dispatched') and due_at>now();
  if in_flight>=concurrency then return; end if;
  select priority_run into last_priority from public.target_checks
    order by attempted_at desc nulls last limit 1;
  -- After an urgent job prefer the oldest routine item. Never delay an
  -- already-due check just because that company was also in the news.
  select q.symbol, p.fresh into sym,urgent from public.target_checks q
  join public.securities_universe s using(symbol)
  left join public.technicals t on t.symbol=q.symbol
  cross join lateral (select coalesce(q.material_at>now()-interval '24 hours'
    and ((q.priority_run and q.due_at<=now() and q.status in
      ('budget_wait','rate_limited','provider_error','transport_error','cache_error','running','dispatched'))
      or q.attempted_at is null or (q.material_at>q.attempted_at
      and q.attempted_at<=now()-interval '30 minutes')),false) as fresh) p
  where s.is_active and s.asset_type='stock' and (q.due_at<=now() or p.fresh)
  order by case when last_priority then q.due_at<=now() else p.fresh end desc,
     case when not coalesce(last_priority,false) and p.fresh then q.material_at end desc nulls last,
     (q.sample_mean is not null) desc,
     (extract(epoch from now()-coalesce(q.attempted_at,timestamptz 'epoch'))/3600.0)
       * (1+ln(1+greatest(coalesce(t.market_cap,0),0)/1e9)) desc,
     q.attempted_at nulls first, q.symbol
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

-- Counting the in-flight set runs on every tick.
create index if not exists target_checks_in_flight on public.target_checks(status,due_at)
  where status in ('running','dispatched');

select cron.unschedule('target-audit');
select cron.schedule('target-audit','10 seconds','select public.dispatch_target_check()');
