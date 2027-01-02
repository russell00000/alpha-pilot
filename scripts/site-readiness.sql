-- Read-only preflight. Review flags need a separate approval check.
-- The embedded analyst mean is an input, so this gap is not an accuracy score.
with inputs as (
 select s.symbol,s.asset_type,v.as_of,v.result as r,
 case when jsonb_typeof(v.result->'peer_target_12m')='number' then (v.result->>'peer_target_12m')::numeric end as peer,
 case when jsonb_typeof(v.result#>'{balanced_12m,target}')='number' then (v.result#>>'{balanced_12m,target}')::numeric end as target,
 case when jsonb_typeof(v.result#>'{balanced_12m,analyst_weight}')='number' then (v.result#>>'{balanced_12m,analyst_weight}')::numeric end as w,
 case when jsonb_typeof(v.result#>'{analyst,targets,mean}')='number' then (v.result#>>'{analyst,targets,mean}')::numeric end as consensus,
 case when jsonb_typeof(v.result#>'{price,value}')='number' then (v.result#>>'{price,value}')::numeric end as spot
 from public.securities_universe s left join public.valuations v on v.ticker=replace(s.symbol,'.','-')
 where s.is_active
), checks as (
 select symbol,asset_type,case
 when asset_type is distinct from 'stock' then 'outside_company_model'
 when r is null then 'missing'
 when r->>'listed_peers_version' is distinct from '1' or r->>'ticker' is distinct from replace(symbol,'.','-') or
      r->>'target_revision' is distinct from 'balanced-1' or r->>'engine_version' is distinct from 'valuation-v5.2' then 'verify_snapshot'
 when as_of is null or as_of not between now()-interval '24 hours' and now() then 'stale_or_future'
 when r#>'{review,required}' is distinct from 'false'::jsonb then 'check_review'
 when not coalesce(spot>0 and target>0 and peer>0,false) then 'unavailable'
 when w is null or w not between 0 and 1 or (w>0 and coalesce(consensus,0)<=0)
   or abs(target-(peer*(1-w)+coalesce(consensus,0)*w))>0.01 then 'invalid_blend'
 when abs(target/spot-1)>0.5 then 'large_spot_gap'
 when consensus is null or consensus<=0 then 'no_benchmark'
 when abs(target/consensus-1)>0.25 then 'large_consensus_gap'
 else 'screen_pass' end as outcome
 from inputs
)
select asset_type,outcome,count(*) as listings,(array_agg(symbol order by symbol))[1:12] as examples
from checks group by asset_type,outcome order by asset_type,outcome;
