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
