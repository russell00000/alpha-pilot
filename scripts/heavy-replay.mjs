// Offline scenario using real listing metadata, synthetic peer lists and news.
// Usage from repo: node scripts/heavy-replay.mjs SNAPSHOT_DIRECTORY [tick] [paired_pct] [miss_offset] [session_loss_pct] [price_match_pct] [poll_seconds] [stress_seconds] [--cold]
import fs from 'node:fs'
import path from 'node:path'
// Optional sensitivity inputs. The percentage is hypothetical, not measured.
const args=process.argv.filter(x=>x!=='--cold')
const tick=Number(args[3]??9),paired=Number(args[4]??0)
if(![8,9].includes(tick)||!(paired>=0&&paired<=100))throw Error("Expected 8 or 9 seconds and 0 to 100 percent")
// Shift the miss pattern for sensitivity runs without changing its threshold.
const shift=Number(args[5]??0)
if(!Number.isInteger(shift)||shift<0||shift>=100)throw Error('Expected miss offset 0..99')
// Three simulated workers start with empty session caches. An optional
// percentage of jobs lose their session, requiring two more estimate calls.
const churn=Number(args[6]??0)
if(!(churn>=0&&churn<=100))throw Error('Expected session loss percentage 0..100')
// Sensitivity only. Of recently fetched subjects, what fraction also
// pass the live quote and forecast integrity tests? Default to no savings.
const match=Number(args[7]??0)
if(!(match>=0&&match<=100))throw Error('Expected price match percentage 0..100')
const poll=Number(args[8]??tick)
if(poll!==tick && !(tick===8 && poll===2))throw Error('Fast polling requires the eight-second start guard')
const stress=Number(args[9]??30)
if(!Number.isInteger(stress)||stress<20||stress>95)throw Error('Stress duration must be 20..95 seconds')
const read = name => JSON.parse(fs.readFileSync(path.join(args[2],name+'.json'),'utf8'))
const index = rows => new Map(rows.map(r=>[r.symbol,r]))
const sic=read("industries2"), f=index(read("fundamentals")), prices=index(read("technicals"))
const stocks=read("securities_universe").filter(s=>s.is_active&&s.asset_type==="stock").map(s=>{
  const key=s.symbol, sector=f.get(key)?.sector??'~'
  return {key,sector,cap:prices.get(key)?.market_cap??0,industry:sic[key.replaceAll('.','-')]?.[1]??sector}
})
const cmp=(a,b)=>a<b?-1:a>b?1:0
const bySize=(a,b)=>b.cap-a.cap||cmp(a.key,b.key)
function groups(field){
  const out=new Map()
  for(const s of [...stocks].sort(bySize)){
    if(!out.has(s[field]))out.set(s[field],[])
    out.get(s[field]).push(s)
  }
  return out
}
const industries=groups("industry"), sectors=groups("sector")
for(const s of stocks){
  // Approximate a screening panel with size neighbours, filling thin groups
  // from the wider sector. Do not use this synthetic panel for valuations.
  const near=g=>{
    const i=g.indexOf(s)
    return g.slice(Math.max(0,i-16),i+17).sort((a,b)=>Math.abs(a.cap-s.cap)-Math.abs(b.cap-s.cap))
  }
  s.peers=[...new Set([...near(industries.get(s.industry)),...near(sectors.get(s.sector))])].filter(p=>p!==s).slice(0,16)
}
const bySector=(a,b)=>cmp(a.sector,b.sector)||bySize(a,b)
// Match the frozen SQL ordering for a common due hour without sample overrides.
const span=Math.ceil(stocks.length/4)
;[...stocks].sort(bySector).forEach((s,i)=>s.position4=(i%span)*4+Math.floor(i/span))
const striped=(a,b)=>a.position4-b.position4
// Experimental sector round-robin comparison.
for(const group of sectors.values())group.forEach((s,i)=>s.position=i)
const interleave=(a,b)=>a.position-b.position||bySector(a,b)
function simulate(order,peerCount,delay,missRate,warm){
  const rosters=new Set(),retryAt=new Map(),invalidated=new Map()
  const queue=[...stocks].sort(order), cache=[new Map(),new Map(),new Map()]
  const caps=[48,30,30], used=[0,0,0], ledger=[], ready=[], done=new Set()
  const sessionAt=[-Infinity,-Infinity,-Infinity]
  let previous=-Infinity,minSpacing=Infinity,maxRunning=0,job=0,reusedSubjects=0,avoidedSessions=0,preflightWaits=0
  const newsRetries=[],peak=[0,0,0]
  let lastNews=0,retried=0,news=0, waits=0, start=11, finish=null, newsIndex=0
  // Empty pricing caches and no curated overrides. News
  // demand is continuous. Retry deferred news before generating new demand.
  // Routine jobs rejoin the end of the queue. Keep both counts separate.
  // News counts successful extra checks only. No latency guarantee is inferred.
  for(let t=0;t<86400+poll;t+=poll){
    while(ledger.length&&ledger[0].t<=t-61)ledger.shift().cost.forEach((n,i)=>used[i]-=n)
    while(ready.length&&ready[0].t<=Math.min(t,86400)){
      const run=ready.shift()
      for(const [i,id] of run.writes) if((invalidated.get(id)??-1)<=run.t-delay) cache[i].set(id,run.t-delay)
      if(run.ok){
        if(run.priority){news++;lastNews=run.t}
        else done.add(run.stock.key)
      }
      if(!finish&&done.size===stocks.length)finish=run.t
    }
    // Stop generating new demand after routine coverage. Drain only
    // outstanding news, including backed-off retries, up to the deadline.
    if(t>=86400 || (finish && news===newsIndex))break
    if(finish && (!newsRetries.length || newsRetries[0].due>t))continue
    if(t-previous<tick||ready.length>=3||used[0]>38||used[1]>25||used[2]>25)continue
    if(start>=11 && (used[0]>32||used[1]>22||used[2]>21))continue
    const priority=(finish!==null || start>=6) && used[0]<=32 && used[1]<=22 && used[2]<=21
    if(!priority&&(!queue.length||(retryAt.get(queue[0].key)??0)>t))continue
    minSpacing=Math.min(minSpacing,t-previous)
    previous=t
    start=priority?0:start+1
    const retry=priority && newsRetries.length && newsRetries[0].due<=t ? newsRetries.shift() : null
    const stock=priority?(retry?.stock??stocks[(newsIndex++*113)%stocks.length]):queue.shift()
    if(retry)retried++
    if(priority&&!retry){
      for(const store of cache)store.delete(stock.key)
      invalidated.set(stock.key,t)
      rosters.delete(stock.key)
    }
    const peers=stock.peers.slice(0,peerCount)
    // Approximate ten passing company peers using saved caps. Avoid
    // projecting savings for unknown SIC, financials or unknown margins.
    if(peers.length>10 && stock.cap>0 && stock.cap<=200e9 && typeof stock.industry==='number' &&
      (stock.industry<6000||stock.industry>6799) &&
      peers.slice(0,10).every(p=>p.cap/stock.cap>=0.2&&p.cap/stock.cap<=5))peers.length=10
    const worker=job++%3
    if((job*37+shift)%100<churn)sessionAt[worker]=-Infinity
    const setup=t-sessionAt[worker]>=1800?2:0
    const cost=[0,0,0], writes=[]
    let ok=true
    for(let i=0;i<3;i++){
      const reused=!priority && (rosters.has(stock.key)||(stock.rank%100<warm&&!invalidated.has(stock.key)))
      const benchmarkHit=(stock.rank*37+17)%100<paired
      const recent=i===1 && !priority && (cache[1].get(stock.key)??-Infinity)>t-3600 &&
        (stock.rank*47+shift)%100<match
      const base=[(reused?4:stock.cap>200e9?7:6)-(benchmarkHit?1:0),recent?setup:1+setup,2][i]
      const panel=peers.slice(0,[16,7,7][i])
      const cold=panel.filter(p=>(cache[i].get(p.key)??-Infinity)<=t-21600)
      if(recent)reusedSubjects++
      if(recent&&!cold.length){if(setup)avoidedSessions++;continue}
      const left=caps[i]-used[i]
      // The subject's daily chart is already charged before estimate admission.
      const denied=i===1 && left<base+cold.length
      if(denied){preflightWaits++;cost[2]=1}
      cost[i]=denied?0:Math.min(left,base+cold.length)
      if(i===1 && setup && cost[i]>=setup)sessionAt[worker]=t
      if(i===0 && cost[i]>=base)rosters.add(stock.key)
      if(!recent && cost[i]>=base)writes.push([i,stock.key])
      for(const p of cold.slice(0,Math.max(0,cost[i]-base))){
        if(missRate===0||((shift+start*37+p.key.charCodeAt(0)*23+i*11)%100)>=missRate)writes.push([i,p.key])
      }
      if(cost[i]<base+cold.length){
        ok=false;waits++
        if(priority)newsRetries.push({stock,due:t+delay+120})
        else {queue.push(stock);retryAt.set(stock.key,t+delay+120)}
        break
      }
    }
    cost.forEach((v,i)=>{
      used[i]+=v;peak[i]=Math.max(used[i],peak[i])
      if(v<0||used[i]>caps[i])throw Error("Rolling feed budget exceeded")
    })
    ledger.push({t,cost})
    ready.push({t:t+delay,writes,priority,stock,ok})
    maxRunning=Math.max(maxRunning,ready.length)
    if(minSpacing<tick||maxRunning>3)throw Error("Unsafe dispatch")
  }
  const pending=newsRetries.length+ready.filter(r=>r.priority&&r.ok).length
  if(newsIndex!==news+pending)throw Error("News event accounting mismatch")
  const hours=seconds=>seconds===null?'>24':(seconds/3600).toFixed(2)
  return [done.size,news,waits,retried,pending,hours(finish),hours(finish && !pending?Math.max(finish,lastNews):null),...peak,shift,churn,match,reusedSubjects,avoidedSessions,preflightWaits,poll,minSpacing,maxRunning]
}
stocks.forEach((s,i)=>s.rank=i)
console.log('tick_seconds,paired_pct,order,rosters_pct,peers,seconds,uncached_pct,routine,news,budget_deferrals,news_retries,pending_news,hours,drained_hours,peak_market,peak_estimates,peak_chart,miss_offset,session_loss_pct,price_match_pct,reused_subjects,avoided_sessions,preflight_waits,poll_seconds,min_start_gap,max_running')
for(const warm of [0,65])for(const n of [4,6,14])for(const [seconds,miss] of [[9,0],[18,10],[stress,20]])for(const [name,order] of [['symbol',(a,b)=>a.key.localeCompare(b.key)],['sector',bySector],['interleave',interleave],['four_way',striped]])
  if(!process.argv.includes('--cold') || (name==='four_way'&&warm===0&&seconds===stress&&n===14))
    console.log([tick,paired,name,warm,n,seconds,miss,...simulate(order,n,seconds,miss,warm)].join(','))
