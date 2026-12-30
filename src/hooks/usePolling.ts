import { useEffect, useRef } from "react";

/**
 * One polling primitive for every live panel on the site.
 *
 * Each panel used to run its own bare `setInterval`, which produced three
 * problems that all surface to the user as the page "blipping":
 *
 *  1. **Polls kept firing in a hidden tab.** Ticker (15s), indices (30s),
 *     Top Movers (60s), Markets (60s), Practice (60s) and headlines (5min)
 *     all carried on in a background tab. Coming back landed several
 *     in-flight responses at once and every panel re-rendered together.
 *
 *  2. **Polls could overlap.** A single `finnhub` call was measured at 6.7s
 *     against a 15s interval; on a slow connection a reply can arrive after
 *     the next one has already been sent, so an older price overwrites a
 *     newer one and the number jumps backwards.
 *
 *  3. **Nothing refreshed on reconnect.** After the network dropped, a panel
 *     sat on stale data until its next tick came round.
 *
 * `startVisiblePolling` is the imperative form, for use inside an existing
 * effect; `usePolling` is the hook form. Both run the callback immediately,
 * then on an interval, but only while the document is visible — and on
 * becoming visible again, or on `online`, they refresh at once if the data
 * is older than one interval. A call is never started while the previous
 * one is still running.
 */

/** Imperative form. Returns the stop function to call on cleanup. */
export function startVisiblePolling(
  fn: () => void | Promise<void>,
  intervalMs: number,
): () => void {
  let timer: number | undefined;
  let inFlight = false;
  let lastRun = 0;
  let disposed = false;

  const run = async () => {
    if (disposed || inFlight) return;
    if (typeof document !== "undefined" && document.hidden) return;
    inFlight = true;
    try {
      await fn();
    } finally {
      inFlight = false;
      lastRun = Date.now();
    }
  };

  const start = () => {
    window.clearInterval(timer);
    timer = window.setInterval(run, intervalMs);
  };

  const onVisibility = () => {
    if (document.hidden) {
      window.clearInterval(timer);
      return;
    }
    // Only pay for an immediate refresh when the data has actually aged.
    if (Date.now() - lastRun >= intervalMs) void run();
    start();
  };

  const onOnline = () => {
    if (!document.hidden) void run();
  };

  void run();
  start();
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);

  return () => {
    disposed = true;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", onOnline);
  };
}

/** Hook form. */
export function usePolling(
  fn: () => void | Promise<void>,
  intervalMs: number,
  enabled = true,
) {
  // Kept in a ref so a caller passing an inline closure does not restart the
  // timer on every render.
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) return;
    return startVisiblePolling(() => fnRef.current(), intervalMs);
  }, [enabled, intervalMs]);
}

export default usePolling;
