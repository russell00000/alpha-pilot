-- Read-only post-deployment audit. Count stale revisions separately even when
-- the base engine identifier has not changed. Run with the operator account.
-- Bind $1 to the same deployment timestamp used in start-validation.sql.
with release as (
  select q.symbol, q.status,
    case when q.attempted_at is null or q.attempted_at < $1::timestamptz then 'awaiting_new_pass'
      when q.status in ('dispatched','running') then q.status
      when q.completed_at is null or q.completed_at < q.attempted_at then 'unfinished'
      when q.status not in ('held','no_peer_target','evaluated') then q.status
      when v.as_of is null or v.as_of < $1::timestamptz or v.as_of > q.completed_at
        or v.result->>'listed_peers_version' is distinct from '1'
        or v.result->>'target_revision' is distinct from 'balanced-1' then 'unverified_snapshot'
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
