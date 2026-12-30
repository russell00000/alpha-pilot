export async function testDaily(db,fs,assert){
  await db.exec(fs.readFileSync('supabase/migrations/20261230160000_daily_budget.sql','utf8'))
  await db.exec(fs.readFileSync('supabase/migrations/20261230180000_peer_rosters.sql','utf8'))
  await db.exec(fs.readFileSync('scripts/enable-daily-validation.sql','utf8'))
  const query=async sql=>(await db.query(sql)).rows
  for(const [feed,n] of [['market',48],['estimates',30],['chart',30],['unknown',0]]){
    const claims=await query(`select claim_validation_call('${feed}') ok from generate_series(1,${n+2})`)
    assert.equal(claims.filter(x=>x.ok).length,n)
  }
  await db.exec(`update target_checks set attempted_at=null, priority_run=false, material_at=null,
    completed_at=null, status='queued',due_at=now(),ticket=null,lease=null;
    update target_checks set material_at=now()-interval '1 minute',due_at=now()+interval '1 day'
    where symbol in ('MSFT','AMD','NVDA');`)
  const fence=async()=> (await query("select invalidated_at from validation_inputs where ticker='NVDA'"))[0].invalidated_at
  const initial=await fence()
  assert.ok(initial)
  await db.exec("update target_checks set material_at=material_at where symbol='NVDA'")
  assert.deepEqual(await fence(),initial)
  const tick=async()=>{
    await db.exec('select dispatch_target_check()')
    return query("select symbol,priority_run from target_checks where status='dispatched' order by attempted_at")
  }
  assert.equal((await tick()).length,0)
  await db.exec("update validation_calls set requested=now()-interval '62 seconds'")
  await db.exec("insert into validation_calls select now(),'market' from generate_series(1,33)")
  assert.equal((await tick()).length,0)
  await db.exec("delete from validation_calls")
  assert.equal((await tick())[0].priority_run,true)
  await db.exec("insert into fundamentals(symbol,sector) values ('T51','Energy'),('T52','Energy'),('T54','Healthcare'); insert into technicals(symbol,market_cap) values('T51',100),('T52',200),('T54',300)")
  const advance=()=>db.exec("update target_checks set attempted_at=attempted_at-interval '8.75 seconds' where attempted_at is not null")
  await advance()
  assert.equal((await tick())[1].priority_run,false)
  await advance()
  assert.deepEqual((await tick())[2],{symbol:"T52",priority_run:false})
  await advance()
  assert.equal((await tick()).length,3)
  await db.exec("update target_checks set status='evaluated',due_at=now()+interval '22 hours',ticket=null where status='dispatched'")
  for(const priority of [false,false,false,false,true]){
    if ((await query("select symbol from target_checks where status='dispatched'")).length===3) await db.exec("update target_checks set status='evaluated',due_at=now()+interval '22 hours',ticket=null where status='dispatched'")
    assert.equal((await tick()).at(-1).priority_run,priority)
    await advance()
  }
  await db.exec("update target_checks set status='rate_limited', completed_at=now() where status='dispatched'")
  assert.equal((await tick()).length,0)
  const coverage=(await query(fs.readFileSync("scripts/daily-coverage.sql","utf8")))[0]
  assert.equal(+coverage.active,6054)
  assert.equal(+coverage.refreshed_24h,0)
  assert.equal(+coverage.overdue_or_missing,6054)
  console.log("Rolling budgets, three-job limit, priority share and throttle pause passed")
}
