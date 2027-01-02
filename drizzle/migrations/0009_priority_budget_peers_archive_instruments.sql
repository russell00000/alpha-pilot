-- lovable-cron-fallback-reviewed: owner explicitly requires the 30-second validation cadence and 10-minute news scan; ticketed work is paced by provider limits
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
-- Internal only. Never cache credentials, raw responses or user input.
create table if not exists public.validation_inputs(
  ticker text primary key, peer jsonb, peer_at timestamptz,
  forecast jsonb, forecast_at timestamptz, monthly jsonb, monthly_at timestamptz
);
create table if not exists public.validation_calls(
  requested timestamptz not null, feed text not null
);
create index if not exists validation_calls_recent on public.validation_calls(feed,requested);
alter table public.validation_calls enable row level security;
alter table public.validation_inputs enable row level security;
revoke all on public.validation_inputs,public.validation_calls from public,anon,authenticated;
grant select,insert,update,delete on public.validation_inputs,public.validation_calls to service_role;

-- Charge before the request. Count actual worker attempts across isolates,
-- including unsuccessful calls. Leave headroom for the app and news.
create or replace function public.claim_validation_call(provider text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare stamp timestamptz; cap int;
begin
  if provider is null or provider not in ('market','estimates','chart') then return false; end if;
  perform pg_advisory_xact_lock(9562316);
  stamp := clock_timestamp();
  cap := case when provider='market' then 48 else 30 end;
  delete from public.validation_calls where requested<=stamp-interval '61 seconds';
  if (select count(*) from public.validation_calls where feed=provider)>=cap then return false; end if;
  insert into public.validation_calls values(stamp,provider);
  return true;
end $$;
revoke all on function public.claim_validation_call(text) from public,anon,authenticated;
grant execute on function public.claim_validation_call(text) to service_role;
-- Private cache retains symbols only, separate from six-hour pricing data.
alter table public.validation_inputs add column if not exists roster jsonb,
  add column if not exists roster_at timestamptz;

-- Mark the moment a new material event enters the queue. Readers reject
-- snapshots started before this fence, including late in-flight writes.
alter table public.validation_inputs add column if not exists invalidated_at timestamptz;
create or replace function public.invalidate_validation_peer()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  insert into public.validation_inputs(ticker,invalidated_at)
    values(replace(new.symbol,'.','-'),clock_timestamp())
    on conflict(ticker) do update set invalidated_at=excluded.invalidated_at;
  return new;
end $$;
revoke all on function public.invalidate_validation_peer() from public,anon,authenticated;
grant execute on function public.invalidate_validation_peer() to service_role;
drop trigger if exists validation_peer_news on public.target_checks;
create trigger validation_peer_news after update of material_at on public.target_checks
  for each row when (new.material_at is not null and new.material_at is distinct from old.material_at)
  execute function public.invalidate_validation_peer();
-- Preserve the first scheduled observation each month, including held cases.
-- No extra cron job. Only the valuation worker supplies the transient payload.
create table if not exists public.forecast_archive(
  ticker text not null, cik text not null, sic int, vintage date not null,
  revision text not null, observed timestamptz not null, origin date not null,
  due date not null, status text not null, tier text, spot numeric not null,
  peer numeric, analyst numeric, analyst_weight numeric, published_target numeric,
  close_date date, actual numeric, settled_at timestamptz,
  primary key(ticker,cik,vintage)
);
alter table public.forecast_archive enable row level security;
revoke all on public.forecast_archive from public, anon, authenticated, service_role;
grant select,insert,update on public.forecast_archive to service_role;
create index if not exists forecast_open on public.forecast_archive(ticker,cik,due) where settled_at is null;

create or replace function public.archive_scheduled_forecast() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  v jsonb := new.result;
  a jsonb := v->'archive_input';
  d date := (new.as_of at time zone 'America/New_York')::date;
  window_data jsonb := a->'prices';
  state text;
  pending record;
  closing record;
  factor numeric;
begin
  if a is null then return new; end if;
  new.result := v - 'archive_input';
  if coalesce(a->>'cik','') !~ '^[0-9]{10}$' or new.ticker is distinct from v->>'ticker'
    or new.as_of is null or new.as_of > now()+interval '5 minutes' then return new; end if;
  state := case when v#>>'{review,required}' is distinct from 'false' then 'held'
    when (v->>'peer_target_12m')::numeric is null then 'no_peer'
    when coalesce((v#>>'{balanced_12m,analyst_weight}')::numeric,0)<=0 then 'peer_only'
    else 'paired' end;
  insert into public.forecast_archive(ticker,cik,sic,vintage,revision,observed,origin,due,status,tier,
      spot,peer,analyst,analyst_weight,published_target)
  values (new.ticker,a->>'cik',(a->>'sic')::int,date_trunc('month',d::timestamp)::date,
      v->>'target_revision',new.as_of,d,(d+interval '1 year')::date,state,
      case when state='paired' then case when v#>>'{balanced_12m,reason}' is null then 'standard' else 'cautious' end end,
      (v#>>'{price,value}')::numeric,(v->>'peer_target_12m')::numeric,
      (v#>>'{analyst,targets,mean}')::numeric,(v#>>'{balanced_12m,analyst_weight}')::numeric,
      case when state<>'held' then (v#>>'{balanced_12m,target}')::numeric end)
  on conflict do nothing;

  -- Use the first completed trading session on or after the anniversary.
  -- Skip partial charts, stale/reused symbols and long suspensions.
  for pending in select * from public.forecast_archive
    where ticker=new.ticker and cik=a->>'cik' and settled_at is null
      and due<d and due>=d-21 and (window_data->>'first')::date<=origin
  loop
    select x.* into closing from jsonb_to_recordset(window_data->'sessions') as x(date date,close numeric)
      where x.date between pending.due and pending.due+5 and x.date<d order by x.date limit 1;
    if not found or closing.close<=0 then continue; end if;
    -- Yahoo Close already reflects splits through the download date.
    -- Convert back to origin share units, excluding dividends.
    select coalesce(exp(sum(ln(x.ratio))),1) into factor
      from jsonb_to_recordset(window_data->'splits') as x(date date,ratio numeric)
      where x.date>pending.origin and x.date<=d;
    update public.forecast_archive set close_date=closing.date, actual=closing.close*factor, settled_at=now()
      where ticker=pending.ticker and cik=pending.cik and vintage=pending.vintage and settled_at is null;
  end loop;
  return new;
end $$;
revoke all on function public.archive_scheduled_forecast() from public,anon,authenticated;
grant execute on function public.archive_scheduled_forecast() to service_role;
drop trigger if exists capture_forecast on public.valuations;
create trigger capture_forecast before insert or update on public.valuations
  for each row execute function public.archive_scheduled_forecast();
-- Keep each listing active and preserve its original market data. Match the
-- instrument description, never a final ticker letter or an issuer name alone.
create or replace function public.listing_instrument(label text, supplied text)
returns text language sql immutable parallel safe set search_path = pg_catalog as $$
 select case
   when supplied is distinct from 'stock' then supplied
   when label ~* '\mwarrants?\s*$' then 'warrant'
   when label ~* '\mrights?(\s+that convert\M.*)?\s*$' then 'right'
   when label ~* '\munits?(,?\s+representing\M.*|\s+of beneficial interest)?\s*$' then
     case
       when label ~* '\m(acquisition|spac|merger)\M' then 'acquisition_unit'
       when label ~* 'L\.P\.|\m(LP|partnership)\M' then 'partnership_unit'
       when label ~* '\mtrust\M' then 'trust_unit'
       when label ~* '\m(corporate|equity) units?\s*$' then 'equity_unit'
       else 'unit' end
   else supplied end
$$;
create or replace function public.set_listing_instrument()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  new.asset_type := public.listing_instrument(new.name,new.asset_type);
  return new;
end $$;
drop trigger if exists classify_listing_instrument on public.securities_universe;
create trigger classify_listing_instrument before insert or update of name,asset_type
on public.securities_universe for each row execute function public.set_listing_instrument();

update public.securities_universe
set asset_type=public.listing_instrument(name,asset_type)
where asset_type='stock' and public.listing_instrument(name,asset_type)<>'stock';
