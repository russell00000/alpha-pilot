// bun scripts/industry-backtest.ts ARCHIVE.json YYYY-MM-DD REVISION
// Input is the service-only forecast_archive row array. Output is research,
// never written to production automatically.
import { guardedBlend } from "../supabase/functions/_shared/valuation/balance.ts";
import { BALANCE } from "../supabase/functions/_shared/valuation/config.ts";

type Row = {
  ticker:string; cik:string; sic:number; origin:string; revision:string; status:string; tier?:string;
  spot:number; peer:number; analyst:number; analyst_weight:number; published_target:number;
  close_date:string|null; actual:number|null; settled_at:string|null;
};
const day = 86400000;
const validDate = (s:string) => typeof s==="string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0,10)===s;
const anniversary = (s:string) => {
  const d = new Date(s);
  d.setUTCFullYear(d.getUTCFullYear()+1);
  if(s.endsWith("02-29")) d.setUTCDate(0);
  return d.getTime();
};
const mean = (a:number[])=>a.reduce((x,y)=>x+y,0)/a.length;
function group<T,K>(items:T[], key:(x:T)=>K) {
  const map = new Map<K,T[]>();
  for(const item of items){
    const k=key(item);
    if(!map.has(k)) map.set(k,[]);
    map.get(k)!.push(item);
  }
  return map;
}
// Error is absolute return error, in percentage points of starting price.
// Give each issuer equal weight within a year, then each year equal weight.
function error(rows:Row[], weight:number|"spot"|"analyst"|"published"){
  const losses = [...group(rows,r=>r.cik).values()].map(issuer=>mean(issuer.map(r=>{
    const estimate = weight==="spot" ? r.spot : weight==="analyst" ? r.analyst :
      weight==="published" ? r.published_target : guardedBlend(r.peer,r.analyst,r.spot,weight) ?? r.peer;
    return Math.abs(estimate-r.actual!)/r.spot*100;
  })));
  return mean(losses);
}
const weights = Array.from({length:11},(_,i)=>i/10);
const positive = (n:unknown)=>typeof n==="number" && Number.isFinite(n) && n>0;
export function backtest(rows:Row[], cutoff:string, revision:string) {
  if(!validDate(cutoff) || !revision) throw Error("Expected a cutoff day and a single model revision");
  const end = Date.parse(cutoff)+day;
  // Five years including the 12-month outcome horizon. The end is exclusive.
  const bounds=Array.from({length:6},(_,i)=>{
    const d=new Date(end);
    d.setUTCFullYear(d.getUTCFullYear()-5+i);
    return d.toISOString().slice(0,10);
  });
  const seen = new Set<string>();
  const bySic = new Map<number,Row[]>();
  const excluded:Record<string,number>={};
  function skip(reason:string){excluded[reason]=(excluded[reason]??0)+1}
  for(const r of rows){
    if(r.revision!==revision){skip("other_revision");continue}
    if(!validDate(r.origin)||r.origin>cutoff||!r.ticker||!/^\d{10}$/.test(r.cik)||
       !Number.isInteger(r.sic)||r.sic<=0||r.sic>9999){skip("invalid_identity_or_date");continue}
    if(r.origin<bounds[0]){skip("before_five_year_window");continue}
    const k=[r.cik,r.ticker,r.origin.slice(0,7)].join(":");
    if(seen.has(k)) throw Error("Duplicate monthly forecast "+k);
    seen.add(k);
    if(!bySic.has(r.sic))bySic.set(r.sic,[]);
    if(r.status!=="paired"){skip("unpaired_or_held");continue}
    if(![r.spot,r.analyst,r.peer,r.published_target].every(positive)){skip("invalid_input");continue}
    if(!positive(r.analyst_weight)||r.analyst_weight>1){skip("invalid_weight");continue}
    const due=anniversary(r.origin);
    if(due>=end){skip("not_due");continue}
    if(r.tier!=="standard"){skip("cautious_or_unknown_policy");continue}
    const close=Date.parse(r.close_date??""), known=Date.parse(r.settled_at??"");
    if(!r.close_date || !validDate(r.close_date) || !(close>=due && close<=due+5*day &&
        known>=close && known<end) || !positive(r.actual)){
      skip("unresolved_or_misaligned");
      bySic.get(r.sic)!.push({...r,actual:null});
      continue;
    }
    bySic.get(r.sic)!.push(r);
  }
  // Train on two years, embargo the third, validate forecasts made in
  // year four against realized closes through year five.
  return {start:bounds[0],cutoff,revision,records:rows.length,excluded,industries:[...bySic].map(([sic,all])=>{
    const boundary=Date.parse(bounds[3]);
    const sets=[0,1,3].map(i=>{
      const from=bounds[i], until=bounds[i+1];
      const panel=all.filter(r=>r.origin>=from && r.origin<until);
      const scored=panel.filter(r=>r.actual!==null && (i===3 || Date.parse(r.settled_at!)<boundary));
      const issuers=new Set(scored.map(r=>r.cik)).size;
      return {from,until,scored,issuers,eligible:panel.length,coverage:panel.length?scored.length/panel.length:0};
    });
    const summary={sic,cohorts:sets.map(({scored,...s})=>({...s,scored:scored.length}))};
    if(sets.some(s=>s.issuers<20 || s.coverage<0.9))return {...summary,decision:"insufficient_history"};
    const train=sets.slice(0,2),test=sets.slice(2);
    const scores=weights.map(analyst=>({analyst,
      train:mean(train.map(s=>error(s.scored,analyst))),
      test:mean(test.map(s=>error(s.scored,analyst)))}));
    const baseline=BALANCE.analyst;
    const choice=scores.slice(1,-1).sort((a,b)=>a.train-b.train ||
      Math.abs(a.analyst-baseline)-Math.abs(b.analyst-baseline))[0];
    const controls={spot:mean(test.map(s=>error(s.scored,"spot"))),
      analyst:mean(test.map(s=>error(s.scored,"analyst"))),
      published:mean(test.map(s=>error(s.scored,"published")))};
    const base=scores.find(s=>s.analyst===baseline)!;
    const passes=choice.test+1<=Math.min(base.test,controls.published) &&
      choice.test<controls.spot && test.every(s=>error(s.scored,choice.analyst)<error(s.scored,baseline));
    return {...summary,controls,scores,trainingWinner:choice.analyst,
      decision:passes?"candidate_for_review":"keep_default",candidate:passes?choice.analyst:null};
  })};
}
if(import.meta.main){
  const [path,cutoff,revision]=Bun.argv.slice(2);
  console.log(JSON.stringify(backtest(await Bun.file(path).json(),cutoff,revision),null,2));
}
