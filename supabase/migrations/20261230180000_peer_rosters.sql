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
