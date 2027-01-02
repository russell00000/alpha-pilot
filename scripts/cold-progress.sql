-- Read only. Bind $1 to the UTC release start used by start-validation.sql.
-- A checked stock can be held or have no target. These count toward queue
-- completion only. Use site-readiness.sql for actual displayed target quality.
with timing as (
  select $1::timestamptz as since,now() as stamp
), inputs as (
  select s.symbol, q.status,q.priority_run,q.completed_at,q.attempted_at,t.since,t.stamp,
    v.result->>'reused_forecast_at' is not null as reused,
    extract(epoch from q.completed_at-q.attempted_at) as seconds,
    coalesce(v.as_of between t.since and t.stamp and
      v.result->>'ticker'=replace(s.symbol,'.','-') and
      v.result->>'engine_version'='valuation-v5.2' and
      v.result->>'target_revision'='balanced-1' and
      v.result->>'listed_peers_version'='1' and
      (v.result->>'calculation_started_at')::timestamptz between t.since and v.as_of
      and q.status in ('evaluated','held','no_peer_target')
      and q.attempted_at between t.since and v.as_of
      and q.completed_at between v.as_of and t.stamp,false) as checked
  from public.securities_universe s cross join timing t
  left join public.target_checks q using(symbol)
  left join public.valuations v on v.ticker=replace(s.symbol,'.','-')
  where s.is_active and s.asset_type='stock'
), counts as (
  select count(*) as active,count(*) filter(where checked) as verified,
    count(*) filter(where not checked) as remaining,
    count(*) filter(where checked and completed_at>=stamp-interval '1 hour') as verified_last_hour,
    count(*) filter(where checked and priority_run) as news_checked,
    count(*) filter(where checked and reused) as reused_forecasts,
    count(*) filter(where checked and reused and priority_run) as unexpected_news_reuse,
    percentile_cont(0.95) within group(order by seconds)
      filter(where checked and completed_at>=stamp-interval '1 hour') as p95_worker_seconds,
    count(*) filter(where checked and seconds>32) as over_32_seconds,
    count(*) filter(where status='budget_wait' and completed_at>=since) as waiting_budget,
    count(*) filter(where status='rate_limited' and completed_at>=stamp-interval '1 hour') as recent_throttles
  from inputs
)
select c.*,since+interval '24 hours' as deadline,
  case when remaining=0 then 0 when stamp>=since and stamp<since+interval '24 hours'
    then ceil(remaining*3600/extract(epoch from since+interval '24 hours'-stamp)) end as required_per_hour,
  case when stamp<since then 'before_start' when remaining=0 then 'accounted'
    when stamp>=since+interval '24 hours' then 'overdue'
    when recent_throttles>0 then 'throttle'
    when stamp<since+interval '1 hour' then 'measuring'
    when verified_last_hour*extract(epoch from since+interval '24 hours'-stamp)<remaining*3600
      then 'below_required_pace' else 'check_coverage' end as pace
from counts c cross join timing;
