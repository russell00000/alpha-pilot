import { afterEvent, BudgetWait } from "./validation-budget.ts";
import { calendarize, type Forecast } from "./valuation/projected.ts";
import { consensus, type matchedConsensus } from "./consensus.ts";

export type Benchmark = NonNullable<ReturnType<typeof matchedConsensus>>;
type Cached = Forecast & { comparison?: { ticker:string; value:Benchmark|null } };
export function stripComparison({comparison:_,...forecast}:Cached): Forecast {
  return forecast;
}

// Only the requested listing's own forecast can be reused. Ordinary peer
// cache lifetime is six hours. The subject has a stricter one-hour limit.
export function recentSubject(row:{forecast?:Cached|null;forecast_at:string|null;invalidated_at?:string|null}|undefined,
  ticker:string,price:number,now:number,invalidated:string|null,force:boolean) {
  const f=row?.forecast, stamp=row?.forecast_at;
  if(force || !stamp || !f || f.ticker!==ticker || f.comparison?.ticker!==ticker ||
      !afterEvent(stamp,invalidated) || !afterEvent(stamp,row?.invalidated_at)) return null;
  const age=now-Date.parse(stamp);
  if(!(age>=0 && age<3600000) || !Number.isFinite(price) || price<=0 ||
      !Number.isFinite(f.price) || Math.abs(f.price/price-1)>0.005 ||
      !Number.isSafeInteger(f.quoteSeconds)) return null;
  const rolled=calendarize(f,new Date(now).toISOString());
  if (!rolled?.eps && !rolled?.sales) return null;
  const b=f.comparison.value;
  if (b!==null && (!b || !consensus({
    targetMeanPrice:{raw:b.mean},numberOfAnalystOpinions:{raw:b.analysts},
    targetLowPrice:{raw:b.low??undefined},targetHighPrice:{raw:b.high??undefined},
  },"USD",price))) return null;
  return {forecast:stripComparison(f),benchmark:f.comparison.value,stamp};
}

// Advisory only. Concurrent workers still claim every individual request
// against the database's rolling budget immediately before sending it.
export function checkEstimateRoom(used:number|null,missing:number,setup:number) {
  if(missing>0 && (used===null || used+missing+setup>30)) throw new BudgetWait();
}
