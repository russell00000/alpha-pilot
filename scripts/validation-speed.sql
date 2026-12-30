-- Latest check per active symbol. Run hourly while the queue has a backlog.
-- A reattempt replaces its prior row, so these counts are conservative.
select
 count(*) filter(where q.attempted_at >= now()-interval '1 hour') as distinct_attempted,
 count(*) filter(where q.completed_at >= now()-interval '1 hour'
   and q.status in ('held','no_peer_target','evaluated')) as distinct_checked,
 count(*) filter(where q.completed_at >= now()-interval '1 hour' and q.status='evaluated') as evaluated,
 count(*) filter(where q.completed_at >= now()-interval '1 hour' and q.status='held') as held,
 count(*) filter(where q.completed_at >= now()-interval '1 hour' and q.status='no_peer_target') as missing,
 count(*) filter(where q.completed_at >= now()-interval '1 hour' and q.status='rate_limited') as throttled,
 count(*) filter(where q.priority_run and q.completed_at >= now()-interval '1 hour'
   and q.status in ('held','no_peer_target','evaluated')) as news_checked,
 count(*) filter(where q.material_at > now()-interval '24 hours'
   and (q.attempted_at is null or q.material_at>q.attempted_at)) as pending_news,
 count(*) filter(where q.due_at<=now()) as due
from public.target_checks q join public.securities_universe s using(symbol)
where s.is_active and s.asset_type='stock';
