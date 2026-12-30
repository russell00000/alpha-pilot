// Append to the PGlite fixture in test-validation-release.mjs before closing.
export async function testNewsPriority(db,fs,assert) {
  await db.exec(fs.readFileSync("supabase/migrations/20261230143000_target_priority.sql","utf8"))
  await db.exec(`update target_checks set attempted_at=now()-interval '1 hour', status='evaluated',
    ticket=null,lease=null,due_at=now()+interval '1 day';
    update target_checks set due_at=now()-interval '1 day',attempted_at=null where symbol='T1'`)
  const send=async events=>(await db.query("select record_target_news($1::jsonb) n",[JSON.stringify(events)])).rows[0].n
  const now=Date.now()
  const news=["MSFT","NVDA"].map((symbol,i)=>({symbol,event_at:new Date(now-10000-i*1000)}))
  assert.equal(await send(news),2)
  assert.equal(await send(news),0)
  const tick=async()=>{
    await db.exec("select dispatch_target_check()")
    return (await db.query("select symbol, priority_run from target_checks where status='dispatched'")).rows
  }
  const finish=async()=>db.exec(`update target_checks set status='evaluated',ticket=null,
    attempted_at=now()-interval '31 seconds',due_at=now()+interval '1 day' where status='dispatched'`)
  const first=[{symbol:'MSFT',priority_run:true}]
  assert.deepEqual(await tick(),first)
  assert.deepEqual(await tick(),first)
  await db.exec("update target_checks set attempted_at=now()-interval '40 seconds' where status='dispatched'")
  assert.deepEqual(await tick(),first) // a slow worker still owns the slot
  await finish()
  await db.exec("update target_checks set attempted_at=now()-interval '28 seconds' where symbol='MSFT'")
  assert.deepEqual(await tick(),[])
  await db.exec("update target_checks set attempted_at=now()-interval '31 seconds' where symbol='MSFT'")
  // Move the clock on the simulated event too, preserving event-before-dispatch.
  await db.exec("update target_checks set material_at=now()-interval '1 minute' where symbol='MSFT'")
  assert.deepEqual(await tick(),[{symbol:'T1',priority_run:false}])
  await finish()
  await db.exec("update target_checks set attempted_at=now()-interval '2 minutes' where symbol='MSFT'")
  await db.exec("update target_checks set status='rate_limited', completed_at=now() where symbol='T2'")
  assert.deepEqual(await tick(),[])
  await db.exec("update target_checks set completed_at=now()-interval '3 minutes' where symbol='T2'")
  assert.deepEqual(await tick(),[])
  await db.exec("update target_checks set attempted_at=now()-interval '62 seconds' where symbol='T1'")
  assert.deepEqual(await tick(),[{symbol:'NVDA',priority_run:true}])
  await finish()
  await db.exec("update target_checks set status='evaluated' where symbol='T2'")
  assert.deepEqual(await tick(),[])
  const speed=(await db.query(fs.readFileSync("scripts/validation-speed.sql","utf8"))).rows[0]
  assert.equal(+speed.distinct_attempted,3)
  console.log('News coalescing, priority, routine fairness, cooldown and throttle checks passed')
}
