-- Optional after the nine-second daily smoke test. Run as the same cron owner.
-- Preserve all deadlines, leases, tickets and news. No new workers.
begin;
do $$
begin
  if exists(select 1 from public.target_checks where status='rate_limited'
      and completed_at>now()-interval '1 hour') then
    raise exception 'Recent provider throttle. Keep the slower schedule.';
  end if;
end $$;
-- Freeze sector and size order once. Rotate through four equal slices so
-- adjacent stocks start at least four ticks apart in a full release cohort.
-- The ranking is only a tie breaker AFTER urgency and deadline hour.
with ordered as (
  select s.symbol, row_number() over(order by f.sector collate "C" nulls last,
    t.market_cap desc nulls last, s.symbol collate "C")-1 as pos,
    (count(*) over()+3)/4 as span
  from public.securities_universe s
  left join public.fundamentals f using(symbol)
  left join public.technicals t using(symbol)
  where s.is_active and s.asset_type='stock'
)
update public.target_checks q
set cold_position=(o.pos%o.span)*4+o.pos/o.span
from ordered o where q.symbol=o.symbol;
select cron.schedule('target-audit','8 seconds','select public.dispatch_target_check()');
commit;
