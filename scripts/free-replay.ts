// Exploratory P/E-only replay. Deliberately separate from industry-backtest.ts.
// Never export these overlapping reconstructions as production forecast vintages.
import { project, type Forecast } from "../supabase/functions/_shared/valuation/projected.ts";
import { peerStats } from "../supabase/functions/_shared/valuation/engine.ts";
import { curatedPeersFor } from "../supabase/functions/_shared/valuation/curated-peers.ts";
import { balancedTarget } from "../supabase/functions/_shared/valuation/balance.ts";
type Opinions = {mean:number; count:number;low:number;high:number};
type Outcome = {actual:number;closeDate:string;analyst:Opinions|null;shorter:Opinions|null};
type Panel = Record<string,{forecasts:Forecast[]; outcomes:Record<string,Outcome>}>;
const sic:Record<string,number>={AAPL:3571,MSFT:7372,GOOGL:7370,META:7370,AMZN:5961,TSLA:3711};
const mean=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length;
export function replay(panel:Panel) {
  const skipped:string[]=[];
  const rows=Object.entries(panel).flatMap(([date,{forecasts,outcomes}])=>
    Object.entries(outcomes).flatMap(([ticker,o])=>{
      const p=forecasts.find(f=>f.ticker===ticker)?.price;
      const names=curatedPeersFor(ticker)?.peers;
      const a=o.analyst;
      if(!p || !a || !names){skipped.push(date+" "+ticker+" lacks price, target or peers");return []}
      const due=new Date(date);due.setUTCFullYear(due.getUTCFullYear()+1);
      const lag=(Date.parse(o.closeDate)-due.getTime())/86400000;
      if(!(lag>=0 && lag<=5 && Number.isFinite(o.actual) && o.actual>0))throw Error("Misaligned outcome");
      const r=project({ticker,price:p,sic:sic[ticker],as_of:date,forecasts,diluted_shares:null,
        net_claims:null,peers:names.map(ticker=>({ticker,market_cap:null}))},"high_growth",peerStats);
      if(!r || r.parts.length!==1 || r.parts[0].label!=="Forward P/E"){
        skipped.push(date+" "+ticker+" lacks eligible P/E panel");return [];
      }
      const peer=r.exit;
      // Policy illustration only. There is no historical Vantage publication decision.
      const policy=balancedTarget(peer,p,{targets:a,source:"ExAnte replay",recommendation:null,retrieved_at:date},date,sic[ticker])!;
      return [{date,ticker,sic:sic[ticker],spot:p,peer,peers:r.parts[0].tickers.join(" "),
        forwardPE:r.parts[0].median,opinions:a.count,analyst:a.mean,shorter:o.shorter?.mean??null,
        policy:policy.target,weight:policy.analyst_weight,closeDate:o.closeDate,actual:o.actual}];
    }));
  if(!rows.length)throw Error("No matched rows");
  const grid=Array.from({length:11},(_,i)=>i/10);
  const controls=["spot","policy"] as const;
  const scores=[];
  for(const window of [90,60]){
    const sample=rows.filter(r=>window===90||r.shorter!==null);
    for(const exclude of ["none",...new Set(sample.map(r=>r.ticker))]){
      const subset=sample.filter(r=>r.ticker!==exclude);
      if(!subset.length)continue;
      for(const w of [...grid,...controls]){
        const err=subset.map(r=>{
          const estimate=typeof w==="number"?r.peer*(1-w)+w*(window===90?r.analyst:r.shorter!):r[w];
          return 100*Math.abs(estimate-r.actual)/r.spot;
        });
        if(window===60 && w==="policy")continue;
        scores.push({days:window,excluded:exclude,n:err.length,analystWeight:w,errorPoints:mean(err)});
      }
    }
  }
  return {rows,scores,skipped};
}
if(import.meta.main){
  const result=replay(await Bun.file(Bun.argv[2]).json());
  console.log(JSON.stringify(result,null,2));
}
