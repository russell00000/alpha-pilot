export class BudgetWait extends Error {
  constructor() { super("Validation request budget reserved"); this.name="BudgetWait"; }
}
export type Feed = "market" | "estimates" | "chart";
/**
 * Reserves one upstream call against the database's rolling per-minute budget, waiting
 * briefly for room rather than giving up the moment the budget is full.
 *
 * A cold valuation makes roughly 38 market calls -- the subject's quote, metrics,
 * recommendations and peer groups, then metrics for up to 26 peer candidates, fetched six
 * at a time -- against a cap of 48 a minute. So a single run very nearly consumes the
 * whole window on its own, and a burst of six that arrives just as the window fills is
 * entirely ordinary.
 *
 * It used to be fatal. The first refusal latched `exhausted`, every later reserve threw
 * at once, and the run was abandoned -- yet the thirty-odd calls it had already made
 * still occupied the rolling window. The retry two minutes later met a window partly
 * filled by the attempt that failed, so it was likelier to fail too. The cache stayed at
 * six valuations out of 3,312 while the queue burned its provider budget making no
 * progress at all.
 *
 * Waiting converts that into backpressure. Entries leave the window continuously as they
 * age past 61 seconds, so room appears within a second or two; pausing for it turns a
 * discarded run into a slightly slower one that finishes.
 *
 * The wait is bounded across the whole run, not per call, because the caller is inside a
 * 95-second timeout (validate-stock's AbortSignal) and many small waits would otherwise
 * add up to a transport error -- which costs an hour's back-off, far worse than the stall
 * it replaced. Once the run has spent its allowance it gives up as before.
 */
export function budgetGuard(claim:(feed: Feed)=>Promise<boolean>,
    opts:{totalWaitMs?:number; stepMs?:number; sleep?:(ms:number)=>Promise<void>} = {}) {
  const totalWaitMs = opts.totalWaitMs ?? 30000;
  const stepMs = opts.stepMs ?? 1000;
  const sleep = opts.sleep ?? ((ms:number) => new Promise<void>(r => setTimeout(r, ms)));
  let exhausted = false, waited = 0;
  return async (feed: Feed) => {
    if (exhausted) throw new BudgetWait();
    for (;;) {
      if (await claim(feed)) return;
      if (waited >= totalWaitMs) { exhausted = true; throw new BudgetWait(); }
      const step = Math.min(stepMs, totalWaitMs - waited);
      waited += step;
      await sleep(step);
    }
  };
}
export function afterEvent(stamp: string | null, invalidated?: string | null) {
  return invalidated == null || (stamp !== null && Date.parse(stamp)>Date.parse(invalidated));
}
/**
 * How long a cached PEER input stays usable: its screening metrics, monthly series and
 * forecast. Not the subject's own figures -- `recentSubject` holds those to one hour and
 * re-checks the price to within 0.5%.
 *
 * This was six hours, against a refresh cadence of 22. So on every pass a stock's peers
 * had always expired, and each valuation refetched metrics for up to 26 candidates: about
 * 38 market calls against a budget of 48 a minute, which is roughly 1,800 valuations a
 * day against demand of 3,613. The universe could not be kept current at that price.
 *
 * Twenty-six hours outlives a full pass, so peers fetched for one stock are still warm
 * for the next stock that shares them -- and most do, since peers are drawn from the same
 * industry and sector. A warm run costs about ten calls instead of thirty-eight, which is
 * the difference between covering the universe and falling steadily further behind.
 *
 * Staleness is bounded by more than the clock. `afterEvent` is checked first and is
 * unconditional, so any peer with recorded material news is refetched however recently it
 * was cached; market-news runs every ten minutes feeding record_target_news. What ages
 * here are screening multiples and margins, which decide which companies are comparable
 * -- a question whose answer does not change within a day.
 */
export const PEER_INPUT_TTL_MS = 26*3600000;

export function freshInput(stamp: string | null, now: number, invalidated?: string | null) {
  const age = stamp ? now-Date.parse(stamp) : NaN;
  return afterEvent(stamp,invalidated) && age >= 0 && age < PEER_INPUT_TTL_MS;
}
