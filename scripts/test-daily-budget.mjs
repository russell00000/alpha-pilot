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
  const advance=()=>db.exec("update target_checks set attempted_at=attempted_at-interval '7.9 seconds' where attempted_at is not null")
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
  await db.exec(`update target_checks set status='evaluated',attempted_at=null,completed_at=null,
    material_at=null,priority_run=false,due_at=now()+interval '1 day',ticket=null,lease=null;
    update target_checks set material_at=now()-interval '10 minutes' where symbol='MSFT';
    update target_checks set priority_run=true,status='budget_wait',attempted_at=now()-interval '5 minutes',
      material_at=now()-interval '6 minutes',due_at=now()-interval '1 minute' where symbol='AMD';
    update target_checks set attempted_at=now()-interval '2 minutes' where symbol in ('T1','T2','T3','T4','T5','T6');`)
  assert.deepEqual(await tick(),[{symbol:"AMD",priority_run:true}])
  await db.exec(`update valuations set as_of=now(), result=jsonb_build_object(
    'listed_peers_version',1,'engine_version','valuation-v5.2','target_revision','balanced-1',
    'peer_target_12m',120,'review',jsonb_build_object('required',false),
    'balanced_12m',jsonb_build_object('analyst_weight',0.4,'target',124),
    'calculation_started_at',now()-interval '8 minutes') where ticker='AMD'`)
  const pending=async()=>Number((await query(fs.readFileSync("scripts/daily-coverage.sql","utf8")))[0].pending_events)
  assert.equal(await pending(),2)
  const audit=async()=> (await query(fs.readFileSync("scripts/daily-coverage.sql","utf8")))[0]
  assert.equal(+(await audit()).balanced_standard,1)
  await db.exec("update valuations set result=jsonb_set(result,'{balanced_12m,analyst_weight}','0.2') where ticker='AMD'")
  assert.equal(+(await audit()).balanced_cautious,1)
  await db.exec("update valuations set result=jsonb_set(result,'{balanced_12m,analyst_weight}','0') where ticker='AMD'")
  assert.equal(+(await audit()).peer_only,1)
  await db.exec(`update valuations set result=result||jsonb_build_object('calculation_started_at',now()-interval '1 minute') where ticker='AMD'`)
  assert.equal(await pending(),1)
  // Retry news after the worker backoff, including expired dispatch leases.
  for (const status of ['provider_error','transport_error','cache_error','rate_limited','running','dispatched']) {
    await db.exec(`update target_checks set material_at=null,priority_run=false,status='evaluated',
      ticket=null,attempted_at=null,due_at=now()+interval '1 day';
      update target_checks set priority_run=true,status='${status}',attempted_at=now()-interval '65 minutes',
        material_at=now()-interval '66 minutes',due_at=now()+interval '1 minute' where symbol='AMD';
      update target_checks set attempted_at=now()-interval '5 minutes' where symbol in ('T1','T2','T3','T4','T5','T6');`)
    await tick()
    assert.equal((await query("select status from target_checks where symbol='AMD'"))[0].status,status)
    await db.exec("update target_checks set due_at=now()-interval '1 minute' where symbol='AMD'")
    assert.deepEqual(await tick(),[{symbol:"AMD",priority_run:true}])
  }
  console.log("Rolling budgets, three-job limit, priority share and throttle pause passed")
}
