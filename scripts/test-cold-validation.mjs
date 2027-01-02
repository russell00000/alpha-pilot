// PGlite fixture, no network or real cron jobs.
export async function testCold(db,fs,assert){
  const query=async sql=>(await db.query(sql)).rows
  const cold=fs.readFileSync('scripts/enable-cold-validation.sql','utf8')
  const daily=fs.readFileSync('scripts/enable-daily-validation.sql','utf8')
  await db.exec(`create table cron.test_job(name text primary key, cadence text);
    create or replace function cron.schedule(text,text,text) returns int language sql as
    'insert into cron.test_job values($1,$2) on conflict(name) do update set cadence=excluded.cadence returning 1';
    update target_checks set status='queued',material_at=null,attempted_at=null,completed_at=null,
       sample_mean=null,priority_run=false,due_at=now(),ticket=null,lease=null;
    update target_checks set status='running',due_at=now()+interval '3 minutes',lease=gen_random_uuid() where symbol='T1';
    update target_checks set status='rate_limited',completed_at=now() where symbol='T2';`)
  await assert.rejects(db.exec(cold),/Recent provider throttle/)
  await db.exec("rollback;update target_checks set status='queued',completed_at=null where symbol='T2'")
  const progress=async hours=>(await db.query(fs.readFileSync('scripts/cold-progress.sql','utf8'),[new Date(Date.now()-hours*3600000)])).rows[0]
  assert.equal((await progress(-1)).pace,'before_start')
  assert.equal((await progress(25)).pace,'overdue')
  assert.equal((await progress(2)).pace,'below_required_pace')
  assert.equal(+(await progress(2)).remaining,6054)
  assert.equal((await progress(0.5)).pace,'measuring')
  const lease=await query("select lease,due_at from target_checks where symbol='T1'")
  await db.exec(cold)
  await db.exec(cold)
  assert.deepEqual(await query("select lease,due_at from target_checks where symbol='T1'"),lease)
  assert.deepEqual(await query("select * from cron.test_job"),[{name:'target-audit',cadence:'8 seconds'}])
  assert.equal(+(await query('select count(distinct cold_position) n from target_checks'))[0].n,6054)
  // T52 and T51 are the top two in Energy. Three jobs separate them.
  assert.deepEqual(await query("select symbol,cold_position::int pos from target_checks where symbol in ('T51','T52') order by pos"),
    [{symbol:'T52',pos:0},{symbol:'T51',pos:4}])
  const tick=async()=>{
    await db.exec("select dispatch_target_check()")
    return (await query("select symbol from target_checks where status='dispatched'")).map(r=>r.symbol)
  }
  await db.exec("insert into validation_calls select now(),'market' from generate_series(1,39)")
  assert.deepEqual(await tick(),[])
  await db.exec("delete from validation_calls;update target_checks set material_at=now(),due_at=now()+interval '2 hours' where symbol='T77'")
  assert.deepEqual(await tick(),['T77'])
  const advance=()=>db.exec("update target_checks set attempted_at=attempted_at-interval '8 seconds',status='evaluated',due_at=now()+interval '1 day',ticket=null where status='dispatched'")
  await advance()
  await db.exec("update target_checks set due_at=now()-interval '2 hours' where symbol='T99'")
  assert.deepEqual(await tick(),['T99'])
  await advance()
  await db.exec("update target_checks set due_at=now()+interval '1 hour' where symbol in ('AAPL','MSFT','NVDA')")
  assert.deepEqual(await tick(),['T52'])
  await advance()
  const next=(await query("select symbol from target_checks where cold_position=1"))[0].symbol
  assert.deepEqual(await tick(),[next])
  await db.exec(daily)
  assert.deepEqual(await query("select * from cron.test_job"),[{name:'target-audit',cadence:'9 seconds'}])
  assert.equal((await query("select symbol from target_checks where cold_position is not null")).length,0)
  console.log("Cold ordering, guard, news, deadlines, leases and rollback passed")
}
