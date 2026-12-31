-- Operator read-only audit. Use the archive itself, without a current-listing
-- join, so delisted and unresolved symbols remain visible.
select revision, vintage, count(*) as snapshots,
 count(*) filter(where status='paired' and tier='standard') as standard,
 count(*) filter(where status='paired' and tier='cautious') as cautious,
 count(*) filter(where status='peer_only') as peer_only,
 count(*) filter(where status='held') as held,
 count(*) filter(where status='no_peer') as no_peer,
 count(*) filter(where actual is not null) as settled,
 count(*) filter(where actual is null and due<(now() at time zone 'America/New_York')::date-5) as unresolved,
 min(due) filter(where actual is null) as first_unsettled_due
from public.forecast_archive group by revision,vintage order by vintage desc, revision;
