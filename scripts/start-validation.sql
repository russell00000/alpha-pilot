-- Run once after both backend functions are verified. Bind $1 to the exact
-- deployment timestamp (UTC). Reuse that timestamp for retries and reporting.
-- Keep all history and active leases. Older work is already first in cron order.
with eligible as (
  select symbol from public.securities_universe
  where is_active and asset_type='stock' and $1::timestamptz <= now()
), scheduled as (
  insert into public.target_checks as q(symbol, due_at)
  select symbol, now() from eligible
  on conflict(symbol) do update set due_at=now()
  where q.due_at>now() and q.status not in ('running','dispatched')
    and (q.attempted_at is null or q.attempted_at < $1::timestamptz)
  returning symbol
)
select (select count(*) from eligible) as active_stocks, count(*) as newly_scheduled from scheduled;
