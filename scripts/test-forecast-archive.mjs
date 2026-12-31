export async function testArchive(db,fs,assert){
  const sql=fs.readFileSync('supabase/migrations/20261231160000_forecast_archive.sql','utf8')
  await db.exec(sql)
  await db.exec(sql)
  const insert=async(asof,patch={},cik="0000001111")=>{
    const v={ticker:"TEST",target_revision:"balanced-1",price:{value:100},peer_target_12m:110,
      analyst:{targets:{mean:120}},review:{required:false},balanced_12m:{target:114,analyst_weight:0.4,reason:null},
      archive_input:{sic:7372,cik,prices:{first:"2022-12-15",sessions:[
        {date:"2024-01-05",close:52},{date:"2024-01-08",close:55},{date:"2024-01-09",close:56}],
        splits:[{date:"2023-06-01",ratio:2}]}},...patch}
    await db.query("insert into valuations values ('TEST',$1,$2) on conflict(ticker) do update set as_of=excluded.as_of,result=excluded.result",
      [asof+"T18:00:00Z",JSON.stringify(v)])
  }
  const rows=async()=> (await db.query("select *,actual::float as outcome from forecast_archive order by origin")).rows
  await insert("2023-01-07")
  await insert("2023-01-08",{peer_target_12m:10})
  assert.equal((await rows()).length,1)
  assert.equal(+(await rows())[0].peer,110)
  assert.equal((await rows())[0].tier,"standard")
  await insert("2023-02-03",{review:{required:true}})
  assert.equal((await rows())[1].published_target,null)
  await insert("2024-01-09",{},"0000002222")
  assert.equal((await rows())[0].outcome,null)
  await insert("2024-01-10")
  assert.equal((await rows())[0].outcome,110)
  assert.equal((await db.query("select result ? 'archive_input' as leaked from valuations where ticker='TEST'")).rows[0].leaked,false)
  await db.exec("update valuations set result='{}' where ticker='TEST'")
  assert.equal((await rows()).length,4)
  assert.equal((await db.query("select has_table_privilege('anon','forecast_archive','select') as ok")).rows[0].ok,false)
  const audit=(await db.query(fs.readFileSync("scripts/forecast-archive-audit.sql","utf8"))).rows
  assert.equal(audit.reduce((n,r)=>n+Number(r.settled),0),1)
  assert.equal(audit.reduce((n,r)=>n+Number(r.held),0),1)
  console.log("Monthly snapshot, identity, held status, split, weekend and archive permissions passed")
}
