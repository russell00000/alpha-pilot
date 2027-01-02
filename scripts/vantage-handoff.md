# Vantage valuation handoff for Claude Code

Use russell00000/alpha-pilot on GitHub. Fetch main and check the valuation-drivers PR before editing. The Downloads archive lacks current functions. Production uses valuation-v5.2. Keep that model identifier compatible with target_validation.

## December 29 checkpoint

Lovable Cloud returned 503 database_paused for project e355cfd4-692c-4805-883f-f074484bb0e4. Confirm Cloud is awake, verify backend and frontend revision horizon-fit-2, check target_checks status counts and cron history, then test fresh results before resuming interrupted work. Avoid duplicate queue resets. Check that held prices stay private. No billing changes.

The stock page separates forecast growth from multiple changes and reports one-peer omissions. Inspect peer_omissions internally. The test recomputes filtering and method availability before history. It leaves target levels unchanged.

## Evidence and follow-up

Frozen December 23 replay, USD per share before history. AAPL 370.88 at unchanged multiples became 278.22 after peers. MSFT 528.06 became 541.93 and reached 592.43 without ORCL. NVDA 180.38 became 286.98 and four of six omissions eliminated the projection. AMD ranged from 510.74 to 610.96 across omissions.

Reconcile MSFT trailing FCF with four aligned SEC quarters and check capex definitions. Test additional economically similar peers for thin groups. Compare cash conversion, capital intensity and growth against liquidity measures on historical, point-in-time holdouts. Evaluate realized 12-month error, coverage and stability by sector. Compare independently with dated licensed analyst data. Avoid using consensus as a fitted target or assuming a brand premium. Run bun test supabase, Deno check on valuation/index.ts, tsc and npm run build.

## Superseding checkpoint for horizon-fit-3

The Database panel confirmed a credit pause with only Top up available. Claude CLI returned expired OAuth. After reactivation deploy valuation and validate-stock together, then verify their revision and queue progress with scripts/validation-release.sql. Existing jobs pick up overdue symbols. Avoid resetting leases or counting prior revisions. At one dispatch per minute, 6,054 stocks require at least 101 hours rounded up. Monitor costs and rate limits before increasing throughput.

Fiscal rollover now requires a quote within seven days for up to 45 days after FY0. Quote age is not analyst revision age. Verify production quoteSeconds coverage after deployment. A January scenario with simulated recent timestamps preserved all seven projections, with no new live forecasts implied. The saved universe audit found 6,054 active stocks and only 30 matching local annual forecast records. Run node scripts/stock-coverage.mjs SNAPSHOT_DIR OUTPUT.csv for the offline coverage check.

## Peer sensitivity correction

The December 23 NVDA snapshot had four eligible peers among six candidates. Removing any eligible peer eliminated the estimate. Earlier counts included two no-op trials. Adding TXN, ADI and NXPI avoided all failures but raised the pre-history estimate from $287.07 to $320.95, further from the frozen $231.21 benchmark. Keep the original basket pending broader testing. Only diagnostic counts change. Retain horizon-fit-3 for price comparisons and verify the new omission counts on fresh calculations.

## January 3, 2027 release instructions (supersedes prior revision)

The tested backend revision is balanced-1. Missing growth or margins now carry the maximum gap for confidence only. Seven complete replay prices stayed unchanged. No purchases or auto top-up.

After the Pro renewal is visible, wake the database in More → Database. Check target-audit and target-enroll cron status and recent leases. Verify tested main is synced, deploy valuation and validate-stock together and confirm a fresh internal response has the new target_revision. Record the exact UTC timestamp at which both functions were deployed. Bind that same timestamp as $1 in scripts/start-validation.sql and scripts/validation-release.sql (for a SQL editor substitute a quoted ISO timestamp). Run the first through an authorized write-capable operator. The second is read-only. Do not reset attempts, clear leases or invoke the dispatcher in a loop. Confirm a new completed check and increasing attempted counts before claiming the pass started. Allow at least 4.2 days for 6,054 stocks at one per minute. Report actual active counts and both benchmark denominators. A later user refresh can supersede a validation snapshot, which the report marks unverified. No benchmark means no accuracy conclusion.

The offline test scripts/test-validation-release.mjs uses PGlite with stubbed network and cron. Run from the project root in an environment with @electric-sql/pglite available.

## January 3 scheduler amendment

After peer_rosters and before deploying the worker, apply supabase/migrations/20261231160000_forecast_archive.sql. Verify the service-only table and capture_forecast trigger, then follow the forecast archive smoke checks below.

Read this before launching the pass. Confirm pg_cron supports 30-second schedules and that target-audit is the existing named job under the same owner. Apply supabase/migrations/20261230143000_target_priority.sql once as the scheduler owner immediately before deploying validate-stock (requires priority_run), valuation and market-news. Verify there is exactly one active target-audit at 30 seconds and one target-material-news at ten minutes. New runs remain serial, back off on rate limits and give overdue work the next slot after priority. A signal requires an issuer tag in the upstream category feed. This is not guaranteed coverage. Verify real tagged story counts and provider freshness. No headline is used in price math.

Run scripts/validation-speed.sql hourly with a backlog. Compare distinct completed checks with the prior 60 per hour ceiling. Track news latency, held and missing results and provider failures. If sustained throttling or costs warrant slowing, reschedule target-audit by the same owner at its original minute interval. To stop background news requests unschedule target-material-news only. Do not remove queue data. Theoretical best for 6,054 first attempts is 50.45 hours without retries or priority repeats.

## Daily mode amendment — supersedes the 30-second steady-state plan

On January 3, apply 20261230143000_target_priority.sql and 20261230160000_daily_budget.sql before the three functions. Keep the 30-second dispatch while smoke testing. Verify validation_calls and validation_inputs populate for scheduled requests, cold jobs complete with refresh true, provider responses are healthy, and no duplicate active cron names exist. With a healthy smoke test run scripts/enable-daily-validation.sql once as the original cron owner to replace the 30-second job. Confirm 11-second cadence, no more than three leased jobs, and rate backoff. Do not activate this schedule with an older worker. To roll back, reapply the target_priority SQL as the same owner, retaining the cache, budget, and queue. Keep monitoring the renewed Cloud allowance. Never enable paid top-ups.

Check scripts/daily-coverage.sql and scripts/validation-speed.sql after deployment and every four hours. Keep one UTC cutoff for the full pass. Measure unique fresh stored results, not attempts. 6,054 distinct daily refreshes require 252.25 per hour on average. Report missing, held, throttled and unverified stocks separately. Never claim daily coverage until observed across a full day. If throughput falls short, diagnose missing inputs, cache hit rates and upstream responses before any additional acceleration. Stop acceleration if costs, provider throttling or failures increase materially.

Internal caps per rolling 61 seconds are 48 scheduled market requests, 30 estimates requests and 30 chart requests. These are local budgets, not vendor guarantees. Other endpoints, sessions and interactive requests share infrastructure. The offline model in scripts/daily-capacity.mjs assumes synchronized calls and jobs finishing within a tick. Eight market and five requests per other feed completed the first pass in 21.58 simulated hours. Ten market requests missed the goal. Actual rates depend on the cold start, reuse, latency, market events and provider availability.

## Heavy-load update for January 3 (supersedes 11-second mode)

Apply 20261230180000_peer_rosters.sql after daily_budget and before deploying the three functions. Test the event trigger, peer-list reuse and queue at 30 seconds first. The explicit enable-daily-validation.sql step now schedules 9 seconds, with up to three live jobs, unchanged 61-second limits, and grouped deadlines. Confirm the active named job is unique. A cached list holds candidate tickers for up to 72 hours. Only the names persist that long. Recheck all eligibility criteria, fetch the subject afresh, and invalidate shared data on material news. News pressure may delay dispatch while the request window clears.

Run node scripts/heavy-replay.mjs .. from this checkout with the saved snapshots. Results use simulated peers and news, sector and size order within one initial deadline cohort, attempts grouped at job start, and no outages. New and repeat news are extra jobs. Counts are successful simulated runs, not an analyst comparison. At 18s with 14 candidates and a 10% miss assumption, the cold and warm runs covered 6054 in 23.71 and 21.41 hours. At 30s and 20% misses, they reached 5422 and 5714 in a day. Mixed deadlines, providers, slow jobs and retries require live measurement.

Remaining work: model real 30s+ latencies, cache misses and deferred news retries. Test reducing avoidable peer financial requests with identical retained peer sets. Do not increase concurrency until shared provider exposure including regulatory filings is bounded. Check Claude Code authentication once before requesting review. Its previous session reported expired OAuth. No new charges.

## Forecast benchmark reuse and stress test

The worker can reuse an independent USD analyst benchmark from the subject's own forecast response when stored consensus is unavailable or news triggers a priority run. Reject mismatched share classes, invalid ranges and fewer than three analysts. Keep Finnhub fallback. Compare stored benchmark availability and retrieval times before considering pacing changes.

Keep nine seconds as default. For a hypothetical eight-second scenario run node scripts/heavy-replay.mjs .. 8 50. The final argument is the assumed percent of stocks avoiding a separate target fetch. At 65% peer list reuse, 30-second jobs and 20% misses, 6,054 stocks and 931 extra news checks finished in 23.65h. Empty lists yielded 5,862 stocks. This is a sensitivity test only. Do not shorten production intervals solely from the simulation. Measure upstream budget headroom, daily coverage and actual service times. The duplicate start guard tolerates small scheduler jitter.

## Retry and price freshness checkpoint

Use balanced-1 for rollout and reporting. Known forward quote timestamps must be within seven days and never in the future even before year-end. Missing timestamps still block rollover. Report pre-news calculations as pending even if written after the event. Verify the saved valuation exists for held and unavailable outcomes as well as priced stocks.

The heavy replay now retries deferred news and reports remaining events. Eight seconds and 50% hypothetical benchmark reuse with 65% list reuse gave 23.61h, 933 extra successful news checks, 49 news retries and zero pending. With no list reuse the same scenario completed 5828 routine stocks in 24h. These are simulation results. Keep nine seconds for initial verification and test real sustained loads before changing cadence. Claude OAuth still expired.

## Listing integrity and news retries

Before expanding the January pass, verify that live USD quoteSummary responses include the matching listing and a recent regularMarketTime (numeric or raw seconds). Sample ordinary and dual-class listings. Check forecast coverage and fallback rates against the previous worker. Reject mismatches and stale quotes before caching. The saved seven-company model replay bypasses ingestion and cannot verify live fields. Include sync-fundamentals in the benchmark guard deployment when available. Keep existing target revision and do not clear the queue. Both dispatchers preserve priority on due failures and expired leases within the event window. PGlite tests cover backoff and retry.

The experimental interleave order in heavy-replay.mjs cycles through sectors by size rank. At eight seconds, 50% paired benchmarks, 65% roster reuse, 14 peers, 30-second jobs and 20% misses it cut simulated budget deferrals from 321 to 279 and finished 6054 routine and 947 news checks in 23.09h. Empty rosters still missed 159 stocks with one pending event. Nine seconds with no paired benchmarks and warm rosters yielded 5771 stocks. No simulated feed budget violations. This is a scheduling experiment only. Keep the sector order until real service times, hourly due cohorts and cache hit rates can be measured.

## Peer screen and capacity checkpoint

Deploy balanced-1 and use its matching release and coverage reports. Sector additions must share the issuer's major SIC group and now also pass the mega-cap margin rule. Missing issuer SIC disables sector expansion. Curated lists and overrides remain unchanged. Review coverage losses before widening anything. When ten screened company peers already qualify, the scheduled worker avoids fetching broader peer metrics. Financial screens still consider the full candidate set. 308 tests passed, four functions type-checked and the 6054-stock queue fixture passed. The frozen seven-name projection check excludes automated peer selection, so it cannot establish whether the tighter screen improves accuracy.

Heavy replay counts news outstanding after the final routine completion in drained_hours. Under the eight-second 50% benchmark reuse sensitivity with 14 candidates, 30-second jobs and 20% misses, warm sector order cleared 6054 stocks plus 933 events in 23.41h. Warm experimental interleaving cleared 6054 plus 940 events in 22.89h. Empty lists still missed 171 and 69 routine stocks respectively. The simulation approximates company eligibility with saved market caps and synthetic groups. Nine seconds and no paired benchmarks yielded 5736 warm sector completions. No changes to production cadence or request budgets. Keep the January safeguards. Claude review still returned OAuth 401.

## December 31 forward projection review

Use balanced-1 for January. Forward peer outlier fences now use log multiples to treat proportional discounts and premiums symmetrically. Reported medians remain in ordinary units. Large relative reratings saturate smoothly at a log move of peerWeight times ln(2). FY0 and FY1 estimates are unchanged. Beyond FY1 the model holds EPS per sales dollar constant at flat share count and fades sales growth, except for financials or missing sales where it fades EPS growth. Software without usable P/FCF can use projected EBITDA if all normal eligibility and bridge checks pass. No change to DCF, target approval checks or provider limits.

Frozen December 23 peer projections before history and publication checks, in USD, using the same saved baskets before and after. Analyst samples are contemporaneous Stock Analysis S&P Global means. These comparisons measure agreement, not realized accuracy.

| Symbol | Prior | Revised | Analyst mean | Code roster or saved fallback |
| --- | ---: | ---: | ---: | ---: |
| MSFT | 541.92 | 589.09 | 635.32 | 540.33 |
| NVDA | 287.07 | 233.35 | 231.21 | 233.35 |
| GOOGL | 284.31 | 363.83 | 391.76 | 333.04 |
| AMD | 569.70 | 565.47 | 643.33 | 565.47 |
| AAPL | 278.23 | 296.91 | 350.33 | 296.91 |
| META | 828.38 | 848.17 | 840.88 | 814.55 |
| AMZN | 254.38 | 271.27 | 327.20 | 323.99 |

The seven-name mean absolute percentage gap fell from 17.44% to 8.66% in sample. AMD deteriorated. Recheck actual peer_sets rows and the live forecast panel after wake, especially MSFT where the log screen excluded ORCL instead of AAPL in the frozen basket. GOOGL and NVDA lost the projection in every eligible single-peer omission. Do not promote a hand-picked basket. Verify thin panels, method availability, held results and unrelated industries against an independent dated sample. No live validation yet. Claude review returned expired OAuth. Tests passed for 312 Bun cases, four Deno entry points, PGlite, TypeScript and production build.

## Balanced target release

Deploy balanced-1 with the new stock page and existing scheduler safeguards. The server returns balanced_12m alongside peer_target_12m. Use the raw peer series for consensus-gap audits and the existing review gates. Never report improved tracking of a consensus included in the blend as forecast accuracy. Check scripts/daily-coverage.sql for balanced_standard, balanced_cautious, peer_only and missing_summary. Verify a held listing, a sparse listing and a covered listing. Run bun test supabase scripts/target-summary.test.tsx.

Stock Analysis identifies S&P Global as its source for aggregate analyst price targets, ratings and forecasts, with TipRanks supplying individual ratings (https://stockanalysis.com/data-sources/). Vantage uses one dated Yahoo Finance snapshot for its analyst leg. Finnhub recommendation counts yield a separate descriptive average from 1 to 5. Never add another analyst series as a third vote. The snapshot timestamp measures retrieval, not revision. No new market API calls. Verify validation_inputs.invalidated_at is deployed before the worker. A failed event lookup, pre-event data or undated fallback prevents blending.

Provisional weights are 60% peer model and 40% analyst mean, or 80/20 for thin, incomplete, dispersed or divergent coverage. Invalid, stale or absent coverage leaves the peer target unchanged. The existing review gate can still withhold the target. The December 23 saved sample lacks ranges, so a simulation substituting the saved analyst means and counts used 80/20 throughout. Before history and approval checks MSFT was 598.34, NVDA 232.92 and GOOGL 369.42. These are illustrative and do not use live Yahoo snapshots. For accuracy testing retain dated peer, analyst and blended forecasts separately and compare against split-adjusted closing prices 12 months later on identical cohorts with missing observations reported.

## Forecast archive smoke checks

During the 30-second smoke test, use scripts/forecast-archive-audit.sql to confirm new scheduled valuations produce monthly snapshots with stable CIKs, SIC where available, separate estimates, weights and review state. Check archive_input is absent from valuations.result. Confirm the existing daily chart request accepts the 400-day timestamp window and events=splits. Check Eastern exchange time, USD, split dates, quote closes and unchanged one-year volatility window. Inspect request duration, cache write errors and Cloud cost before accelerating. No new scheduler or additional market feed request. Do not count unavailable or held cases as successes.

The saved December 23, 2026 seven-stock replay has no matured targets. No industry has qualified. Keep balanced-1 and the provisional weights. Use scripts/industry-backtest.md for the dated input contract, evaluation and approval criteria. Only use time-correct archived forecasts with realized closes. If an authorized historical export appears before deployment, test it separately. Do not treat short-window price moves as 12-month accuracy.

## December 31 free historical data search

See scripts/free-history.md. The exploration matched five stocks on two overlapping 2024 issue dates to realized 2025 closes. The tiny difference between the peer model and 60/40 and large omission sensitivity do not qualify any industry for changes. Keep balanced-1 and the January archive migration. Keep the pilot separate from the approved backtest. No raw public research data in the live application. The broader matched 2026 snapshot is still immature.

## January 1 site and valuation checks

Limit the historical study to five years including outcomes. Deploy market-data alongside valuation, market-news and validate-stock. Confirm current frontend, authenticated read permissions on securities_universe and current model revision. Run scripts/site-readiness.sql alongside the coverage and release reports. It checks active listings, review flags, snapshot identity, weighted arithmetic and unusual gaps. Check flags against live approvals. The embedded mean participates in the blend, so compare the unblended model separately with dated external samples. Do not infer accuracy from agreement.

Time first visit and repeat visit through the displayed target using an authorized session on the published site. Log timeouts, missing targets, review and sign-in separately. Cover different industries, share classes and ETFs, including SPY. Verify a subsequent read within ten minutes reuses eligible snapshots and a changed consensus or news stamp forces reevaluation. Avoid bulk page loads against the live feeds. Use the database audit for universe coverage.

Offline January 1 checks used 6,054 stock and 5,889 ETF records. Nine isolated Chrome routes with quote outages showed the expected sign-in or ETF state. Seven December 23 model examples rendered their supplied amounts at both 375 and 1280 pixels. These were component fixtures with immature outcomes. The 8-second, 75% hypothetical benchmark reuse simulation at 30-second service times, 14 peers and 20% misses took 23.89 hours interleaved from empty rosters and 22.66 hours with 65% reuse. Retain the approved cadence pending measured production headroom.

## January 2 instrument classification and release order

After forecast_archive and before deploying the worker, apply 20270102120000_instrument_types.sql. Verify active totals grouped by asset_type and inspect affected names. The saved snapshot produced 5,609 stock listings, 5,889 ETFs, 172 warrants, 76 rights and 197 units across five unit categories. These are reference counts only. Reconcile changes against current listings. All remain active. No job resets or historical deletes. Existing sync upserts pass through the trigger. Only active stock rows enter the company valuation queue. Unit holders need instrument-specific models.

Deploy valuation before validate-stock, then screener, generate-portfolio, market-data and market-news in the same rollout. Verify listed_peers_version 1 in service snapshots. Screeners and portfolio prompts skip previous results until refreshed. Confirm no stock target for AACOW, AACPR, AACIU, AB or SPY. Check normal stocks and BRK.B. Verify a recent peer set against the current active registry, including any previously curated foreign listings now absent. Compare the issuer, historical price and share class before accepting a gap. Check incomplete scenarios leave supported targets visible.

For local tests copy scripts/test-instrument-types.mjs beside the PGlite installation and run from repository root with saved universe JSON as first argument. The optional second argument writes a classified snapshot for heavy-replay.mjs. Keep exports outside git. In the 30-second 14-peer simulation at 20% misses, nine-second sector ordering completed 5,424 of 5,609 routine checks with empty rosters and no benchmark reuse. At 65% roster reuse it took 23.70 hours. At eight seconds from empty rosters it took 23.91 hours with 682 extra news checks, 105 news retries and none pending. These sensitivity runs do not authorize acceleration. Keep the production safeguards and measure real throughput.

The isolated Chrome test used local fixture responses for seven targets at mobile and desktop widths with incomplete scenarios. All fourteen displayed expected values with one valuation request each. Repeat on signed-in production pages and log actual network and backend time separately.

## January 2 cold-start amendment

Keep the 30-second deployment smoke test. Verify actual reserved calls, news invalidation, release snapshots, available Cloud usage and provider responses. Deploy valuation with its updated shared Yahoo session, estimates and beta modules. Scheduled session setup now uses the estimates budget on each network call. Scheduled jobs skip peer beta charts only when the raw regression already determines beta. Manual runs retain the detailed comparison.

When the prior smoke checks pass, install scripts/enable-daily-validation.sql once at nine seconds. Verify a cohort of completed jobs, call counts and provider status before acceleration. If no throttling, costs are sustainable, the budget RPC is working and jobs complete reliably, apply scripts/enable-cold-validation.sql under the same cron owner for the full cold pass. Check there is one target-audit job at eight seconds. It rotates between four sections of the sorted queue within a deadline hour. Urgent news, oldest deadlines, sample checks, three leases and all feed caps still take precedence. Do not reset the release timestamp, tickets or due dates. The eight-second option also checks the latest job statuses for throttles. Reapply scripts/enable-daily-validation.sql to restore nine seconds and remove the cold ordering. On throttle, retain the automatic pause and slower pacing. Restore the 30-second cadence if costs, budgets or reliability require it.

Run scripts/cold-progress.sql with the same UTC release timestamp as start-validation.sql. Latest snapshots and job statuses only give a conservative count when superseded. Check daily-coverage, site-readiness, validation-release and validation-speed in parallel. Record actual provider throttles from logs, latest statuses can miss earlier retries. The queue completion count includes held and unavailable stocks. Measure live signed-in target display time separately.

Offline reproduction with the classified snapshot directory uses node scripts/heavy-replay.mjs DIR 8 0 OFFSET SESSION_LOSS --cold. The simulation starts with empty caches, 14 synthetic candidate peers, 20% misses, 30-second jobs and no paired benchmark savings. It counts setup calls and charges requests at dispatch. It conservatively models peer chart calls without the new beta shortcut. Offsets rotate deterministic misses, not independent market samples. It omits real network jitter, background traffic, vendor outages, service-specific extra calls and delays. It models a single cohort and continuous news slots, not a guaranteed rolling day.

Across offsets 0 through 99 with empty sessions initially and normal reuse, 5,609 simulated routine checks and 679 to 724 news checks drained in 22.87 to 23.38 hours. At 50% session loss, offsets 0 through 95 by five finished within 23.57 hours. Forced session loss on every job left 21 to 137 stocks unfinished after 24 hours. Do not loosen provider caps to compensate. Inspect session churn, deferrals and actual timings if behind.

## January 2 provider session loss amendment

Use the latest valuation function and shared forecast-reuse, estimates and yahoo-session modules. The valuation worker now checks estimate capacity before opening a session. Every provider call still needs an individual database claim. Only scheduled routine jobs may reuse a stock's own verified forecast for less than one hour, with a fresh quote within 0.5%, matching listing, usable projections and clear news fences. The original retrieval timestamp stays with the comparison. Material news forces a new request.

Keep the staged 30-second, nine-second and eight-second checks above. When the initial pass is falling behind or sessions continually expire, consider scripts/enable-session-loss.sql only after verifying health, no recent throttles, single existing job, available Cloud capacity and cost. Use the same cron owner. This is a two-second capacity poll, up to 43,200 polls per day versus 10,800 at eight seconds. The indexed recent-start check skips most polls. The SQL retains the 7.5-second jitter guard, three leases and all per-request limits. Verify one job and actual spacing. Avoid short polling if Cloud usage or database load is high. Restore eight-second polling after the backlog clears by rescheduling the same target-audit job under its owner with the original command. Restore nine or 30 seconds using the earlier instructions if costs, errors or throttling require it. Never reset release time, in-flight leases or tickets.

Monitor scripts/cold-progress.sql. The unexpected_news_reuse count must be zero. Check p95_worker_seconds, over_32_seconds, throttling, actual Cloud cost, elapsed time, forecast reuse and site latency. Treat missing or held values separately from valid targets. Inspect provider status and billing logs. Reconfirm real rolling coverage before reporting success.

Replay from the classified snapshot with node scripts/heavy-replay.mjs DIR 8 0 OFFSET 100 0 2 30 --cold. Every job lost its session. No savings were assumed for subject forecasts or paired benchmarks. The 100 deterministic miss offsets completed 5,609 routine checks and 647–694 news checks in 22.86–23.54 hours. At 31 and 32 seconds per job, all 20 offsets per duration completed. At 33 seconds per job with no subject reuse, only 5 of 20 completed. At 33 seconds with half of eligible recent forecasts passing the guard, 20 of 20 completed. This is a queue simulation, with synthetic peers and continuous news slots. Provider overhead, database latency, concurrent interactive requests, late arrivals and vendor outages may change actual throughput.
