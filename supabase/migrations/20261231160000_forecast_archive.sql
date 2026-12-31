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
