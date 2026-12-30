# Stock target validation

Apply the target_audit migration first. Deploy get-company-financials,
valuation, sync-fundamentals and validate-stock together, then apply
target_schedule on the configured production project only. The dispatcher
URL is project-specific. Pause before changing projects.

The dispatcher uses a single-use UUID with a three-minute lease.
No caller supplies a ticker. Never expose the service credential, job tickets
or pg_net request headers. Dashboard reads must use an authorized backend.
User requests still require a signed-in session. Internal valuation and SEC
requests use existing server credentials.

The original one-minute dispatcher is superseded by target_priority, then
optionally by scripts/enable-daily-validation.sql after the budget migration
and worker verification. The daily mode starts at most one job every 9 seconds
and allows three jobs in flight. News gets a priority slot after six routine starts under normal budgets.
When capacity is low, after eleven routine starts the queue waits for enough
room to start a priority check. Stocks due in the same hour are grouped by
sector and size to share peer data. Successful jobs are due again after 22 hours. Local budget
deferrals retry after two minutes and failures after one hour. Provider throttling
pauses starts for two minutes and slows them for the next hour. No completion
deadline is guaranteed. Use scripts/daily-coverage.sql to measure stored results.

Yahoo Finance analyst observations expire after 48 hours from retrieval.
They need a USD listing and at least three analyst opinions. Retrieval
time is not the original analyst publication date. Stock Analysis is a
separate manually verified sample with a seven-calendar-day lifetime.
Never infer consensus from a quote or count a missing target as agreement.
A 25% absolute difference is a screening flag, not evidence of forecast accuracy.
The published model separately suppresses extreme peer estimates.
A held result is excluded even if an administrator later approves fair value.

## Operations

Run the following with authorized database access. Check both queue and
comparison status because the valuation cache may predate the latest attempt.

```sql
select status,comparison,count(*),max(attempted_at)
from public.target_validation group by 1,2 order by 1,2;
select symbol,target,consensus,stock_analysis,gap_pct,sample_gap_pct,valued_at
from public.target_validation where comparison='review_gap'
order by greatest(abs(gap_pct),abs(sample_gap_pct)) desc;
```

Pause dispatch while preserving the queue with
`select cron.alter_job(jobid,active:=false) from cron.job where jobname='target-audit';`
and resume with active set to true. Monitor provider errors and rate limits
before resuming. Never increase throughput without confirming available quota.
