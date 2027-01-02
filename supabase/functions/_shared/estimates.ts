import { listingTime, matchedConsensus } from "./consensus.ts";
import { getYahooCrumb, YAHOO_UA } from "./yahoo-session.ts";
import type { Forecast } from "./valuation/projected.ts";
import { PROJECTED } from "./valuation/config.ts";

type Field = { raw?: number };
type Trend = { period: string; endDate: string; earningsEstimate?: Estimate; revenueEstimate?: Estimate };
type Estimate = { avg?: Field; numberOfAnalysts?: Field };
const n = (x?: Field) => typeof x?.raw === "number" && Number.isFinite(x.raw) ? x.raw : null;
const avg = (e?: Estimate) => (n(e?.numberOfAnalysts) ?? 0) >= PROJECTED.minAnalysts ? n(e?.avg) : null;

export async function loadEstimates(symbols: string[], beforeRequest?: () => Promise<void>,
  onBenchmark?: (ticker:string, value:NonNullable<ReturnType<typeof matchedConsensus>>) => void): Promise<Forecast[]> {
  if (!symbols.length) return [];
  const auth = await getYahooCrumb(beforeRequest);
  if (!auth) return [];
  const signal = AbortSignal.timeout(8500);
  let throttled = false;
  const out: Forecast[] = [];
  async function one(ticker: string) {
    await beforeRequest?.();
    try {
      const url = new URL(
        "https://query2.finance.yahoo.com/v10/finance/quoteSummary/" +
          encodeURIComponent(ticker.replaceAll(".", "-")),
      );
      url.searchParams.set("modules", "price,financialData,earningsTrend,defaultKeyStatistics");
      url.searchParams.set("crumb", auth!.crumb);
      const r = await fetch(url, { headers: { "User-Agent": YAHOO_UA, Cookie: auth!.cookie }, signal });
      if (!r.ok) {
        if (r.status === 429 || r.status === 403) throttled = true;
        return;
      }
      const v = (await r.json()).quoteSummary?.result?.[0];
      const quoteSeconds = listingTime(ticker, v);
      if (quoteSeconds === null) return;
      const fd = v.financialData, price = n(v.price.regularMarketPrice);
      if (onBenchmark) {
        const benchmark=matchedConsensus(ticker,v.price,fd,price);
        if (benchmark) onBenchmark(ticker,benchmark);
      }
      const trends: Trend[] = v.earningsTrend?.trend ?? [];
      const a = trends.find((x) => x.period === "0y"), b = trends.find((x) => x.period === "+1y");
      if (!a || !b || !price || price <= 0 || fd?.financialCurrency !== "USD") return;
      out.push({
        ticker,
        price,
        quoteSeconds,
        ev: n(v.defaultKeyStatistics?.enterpriseValue),
        revenue: n(fd.totalRevenue),
        ebitda: n(fd.ebitda),
        fcf: n(fd.freeCashflow),
        marketCap: n(v.price.marketCap),
        fy0: a.endDate,
        fy1: b.endDate,
        eps0: avg(a.earningsEstimate),
        eps1: avg(b.earningsEstimate),
        sales0: avg(a.revenueEstimate),
        sales1: avg(b.revenueEstimate),
      });
    } catch { /* missing or timed-out estimates cannot participate */ }
  }
  for (let i = 0; i < symbols.length && !signal.aborted && !throttled; i += 3) {
    await Promise.all(symbols.slice(i, i + 3).map(one));
  }
  if (beforeRequest && throttled) throw new Error("Estimates 429 or access denied");
  return out;
}
