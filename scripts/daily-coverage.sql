-- Count fresh stored valuations separately from retries, held and missing targets.
with active as (
  select s.symbol, q.status, q.material_at, q.attempted_at, q.completed_at, v.as_of,
    (v.result->>'calculation_started_at')::timestamptz as started_at,
    v.result->>'listed_peers_version' as roster_version, v.result->>'target_revision' as revision, v.result->>'engine_version' as model,
    v.result->'balanced_12m'->>'analyst_weight' as analyst_weight,
    (v.result->'review'->>'required') = 'false' and
      jsonb_typeof(v.result->'peer_target_12m')='number' as available
  from public.securities_universe s
  left join public.target_checks q using(symbol)
  left join public.valuations v on v.ticker=replace(s.symbol,'.','-')
  where s.is_active and s.asset_type='stock'
), audited as (
  select *,coalesce(as_of between now()-interval '24 hours' and now()
    and roster_version='1' and revision='balanced-1' and model='valuation-v5.2',false) as fresh from active
)
select count(*) as active,
 count(*) filter(where fresh) as refreshed_24h,
 count(*) filter(where not fresh) as overdue_or_missing,
 count(*) filter(where fresh and available) as fresh_targets,
 count(*) filter(where fresh and available and analyst_weight='0.4') as balanced_standard,
 count(*) filter(where fresh and available and analyst_weight='0.2') as balanced_cautious,
 count(*) filter(where fresh and available and analyst_weight='0') as peer_only,
 count(*) filter(where fresh and available and analyst_weight is null) as missing_summary,
 count(*) filter(where status='budget_wait') as deferred_for_budget,
 count(*) filter(where status='rate_limited') as provider_throttles,
 count(*) filter(where material_at>=now()-interval '24 hours' and (not fresh or started_at is null or material_at>started_at)) as pending_events,
 count(*) filter(where status in ('running','dispatched')) as in_progress
from audited;
