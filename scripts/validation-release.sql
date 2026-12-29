-- Read-only post-deployment audit. Count stale revisions separately even when
-- the base engine identifier has not changed. Run with the operator account.
with release as (
  select q.symbol, q.status,
    case when v.result->>'target_revision' is distinct from 'horizon-fit-3' then 'missing_or_previous_revision'
      when q.status is distinct from 'evaluated' then coalesce(q.status,'queued')
      when q.target is null then 'expired_or_held'
      else q.comparison end as outcome,
    q.gap_pct, q.sample_gap_pct
  from public.target_validation q
  left join public.valuations v on v.ticker=replace(q.symbol,'.','-')
)
select outcome,count(*) as securities,
 count(gap_pct) filter(where outcome in ('within_25pct','review_gap')) as consensus_comparisons,
 count(sample_gap_pct) filter(where outcome in ('within_25pct','review_gap')) as sample_comparisons
from release group by outcome order by outcome;
