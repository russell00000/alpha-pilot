// Reuse the volatility request. Store only completed US sessions, and
// record the split events needed to express a later close per original share.
type Chart = {
  meta?: { symbol?: string; currency?: string; exchangeTimezoneName?: string };
  timestamp?: number[];
  indicators?: { quote?: {close?: (number|null)[]}[] };
  events?: {splits?: Record<string,{date:number;numerator:number;denominator:number}>};
};
const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",
});
const day = (seconds:number) => eastern.format(seconds*1000);
export function outcomeWindow(chart:Chart | undefined, ticker:string, now:number) {
  const meta = chart?.meta, times = chart?.timestamp, prices = chart?.indicators?.quote?.[0]?.close;
  if (meta?.currency !== "USD" || meta.exchangeTimezoneName !== "America/New_York" ||
      meta.symbol?.toUpperCase().replaceAll(".","-") !== ticker || !Array.isArray(times) ||
      !Array.isArray(prices) || prices.length !== times.length || !times.length) return null;
  const valid = (t:number) => Number.isSafeInteger(t) && t>0 && t*1000<=now;
  if (!valid(times[0])) return null;
  const today = day(now/1000);
  const sessions: {date:string;close:number}[] = [];
  for (let i=Math.max(0,times.length-25);i<times.length;i++) {
    const t=times[i], close=prices[i];
    if (!valid(t) || day(t)>=today) continue;
    if (typeof close !== "number" || !Number.isFinite(close) || close<=0) return null;
    sessions.push({date:day(t),close});
  }
  const splits: {date:string;ratio:number}[] = [];
  for (const s of Object.values(chart?.events?.splits ?? {})) {
    if (!s || !valid(s.date) || !(s.numerator>0 && s.denominator>0) ||
        !Number.isFinite(s.numerator/s.denominator)) return null;
    splits.push({date:day(s.date),ratio:s.numerator/s.denominator});
  }
  return {first:day(times[0]),sessions,splits};
}
