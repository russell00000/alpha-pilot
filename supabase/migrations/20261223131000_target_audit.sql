-- One row per active stock. No credentials or raw valuations in cron logs.
create table public.target_checks (
 symbol text primary key, due_at timestamptz not null default now(),
 attempted_at timestamptz, completed_at timestamptz, attempts integer not null default 0,
 status text not null default 'queued', ticket uuid unique, lease uuid, http_status int,
 sample_mean numeric, sample_date date
);
alter table public.target_checks enable row level security;
revoke all on public.target_checks from public,anon,authenticated;
grant select,insert,update,delete on public.target_checks to service_role;
create table public.target_consensus (
 symbol text primary key, mean numeric not null check(mean>0), low numeric, high numeric,
 analysts int not null check(analysts>=3), fetched_at timestamptz not null
);
alter table public.target_consensus enable row level security;
revoke all on public.target_consensus from public,anon,authenticated;
grant select,insert,update,delete on public.target_consensus to service_role;
insert into public.target_checks(symbol)
 select symbol from public.securities_universe where is_active and asset_type='stock';
create view public.target_validation with (security_invoker=true) as
with inputs as (
 select s.symbol,q.status,q.attempted_at,q.completed_at,q.http_status,q.attempts,
 v.as_of as valued_at, v.result->>'engine_version' as version,
 case when v.as_of>now()-interval '7 days' and v.result->>'engine_version'='valuation-v5.2'
 and v.result->'review'->>'required'='false' then (v.result->>'peer_target_12m')::numeric end as target,
 case when c.fetched_at>now()-interval '48 hours' then c.mean end as consensus,
 c.fetched_at,c.analysts,case when q.sample_date>=current_date-6 then q.sample_mean end as stock_analysis,
 q.sample_date, t.updated_at as quote_updated, f.updated_at as fundamentals_updated
 from public.securities_universe s left join public.target_checks q using(symbol)
 left join public.target_consensus c using(symbol)
 left join public.technicals t using(symbol) left join public.fundamentals f using(symbol)
 left join public.valuations v on v.ticker=replace(s.symbol,'.','-')
 where s.is_active and s.asset_type='stock'
)
select *,round(100*(target/nullif(consensus,0)-1),2) as gap_pct,
 round(100*(target/nullif(stock_analysis,0)-1),2) as sample_gap_pct,
 case when target is null then coalesce(status,'queued')
 when consensus is null and stock_analysis is null then 'no_benchmark'
 when abs(target/consensus-1)>0.25 or abs(target/stock_analysis-1)>0.25 then 'review_gap'
 else 'within_25pct' end as comparison
from inputs;
revoke all on public.target_validation from public,anon,authenticated;
grant select on public.target_validation to service_role;
