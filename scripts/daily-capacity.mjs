// Capacity scenarios, not observed feed usage. Assume jobs finish by the next
// tick and their requests land together. Real durations, failures and retries
// must be measured after rollout.
const universe=Number(process.argv[2]??6054)
for(const [market,estimates] of [[6,3],[7,4],[8,5],[10,5],[12,6],[20,8]]){
  const chart=estimates
  let recent=[], routine=0,news=0, waits=0,finish=null,started=0
  for(let t=0;t<86400;t+=11){
    recent=recent.filter(r=>t-r.t<61)
    const used=k=>recent.reduce((n,r)=>n+r[k],0)
    const m=used('m'),e=used('e'),c=used('c')
    if(m>40||e>25||c>25) continue
    const priority=started++%7===0
    const calls={t,m:Math.min(48-m,market),e:0,c:0}
    if(calls.m===market) calls.e=Math.min(30-e,estimates)
    if(calls.e===estimates) calls.c=Math.min(30-c,chart)
    recent.push(calls)
    if(calls.m<market||calls.e<estimates||calls.c<chart){waits++;continue}
    if(priority)news++
    else if(++routine===universe)finish=((t+11)/3600).toFixed(2)
  }
  console.log({market,estimates,chart,routine,news,waits,hours:finish??">24"})
}
