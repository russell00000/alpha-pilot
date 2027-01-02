// Run from repository root with PGlite. Optional argument is a saved universe.
import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const db=new PGlite()
const sql=fs.readFileSync('supabase/migrations/20270102120000_instrument_types.sql','utf8')
await db.exec('create table securities_universe(symbol text primary key,name text,asset_type text,is_active boolean)')
const load=async rows=>db.query('insert into securities_universe select symbol,name,asset_type,is_active from jsonb_to_recordset($1::jsonb) as s(symbol text,name text,asset_type text,is_active boolean) on conflict(symbol) do update set name=excluded.name,asset_type=excluded.asset_type',[JSON.stringify(rows)])
const cases=[
 ['W','West Corp Common Stock','stock'],['BRK.B','Class B Common Stock','stock'],
 ['UW','United - Warrants','warrant'],['RI','Rights Management Inc.','stock'],
 ['RA','XYZ Rights that convert into common shares','right'],['RU','Acquisition Co. - Units','acquisition_unit'],
 ['LP','Company LP Common Units representing partner interests','partnership_unit'],
 ['TR','Trust Units of Beneficial Interest','trust_unit'],['CU','Company Corporate Units','equity_unit'],
 ['X','ABC - Units','unit'],['Z','Fund Units','etf'],['QQQ','Index Fund','etf']
]
const fixtures=cases.map(([symbol,name,t])=>({symbol,name,asset_type:t==='etf'?'etf':'stock',is_active:true}))
await load(fixtures)
const check=async()=>{
 const got=(await db.query('select * from securities_universe')).rows
 for(const [symbol,,kind] of cases)assert.equal(got.find(r=>r.symbol===symbol&&r.is_active)?.asset_type,kind,symbol)
}
await db.exec(sql)
await check()
await load(fixtures)
await db.exec(sql)
await check()
await db.exec('truncate securities_universe')
if(process.argv[2]){
 const rows=JSON.parse(fs.readFileSync(process.argv[2]))
 await load(rows)
 const saved=(await db.query('select * from securities_universe order by symbol')).rows
 assert.equal(saved.length,rows.length)
 console.log((await db.query('select asset_type,count(*) from securities_universe where is_active group by 1 order by 1')).rows)
 await db.exec(`create table target_checks(symbol text primary key,due_at timestamptz,status text default 'queued',attempted_at timestamptz);
   create table valuations(ticker text primary key,as_of timestamptz,result jsonb)`)
 const release=fs.readFileSync('scripts/start-validation.sql','utf8')
 const [run]=(await db.query(release,[new Date(Date.now()-10000)])).rows
 const eligible=saved.filter(r=>r.is_active && r.asset_type==='stock')
 assert.equal(Number(run.newly_scheduled),eligible.length)
 const queued=(await db.query('select symbol from target_checks order by symbol')).rows
 assert.deepEqual(queued.map(r=>r.symbol),eligible.map(r=>r.symbol))
 const audit=(await db.query(fs.readFileSync('scripts/site-readiness.sql','utf8'))).rows
 assert.equal(audit.reduce((s,r)=>s+Number(r.listings),0),saved.filter(r=>r.is_active).length)
 assert.ok(audit.every(r=>r.outcome===(r.asset_type==='stock'?'missing':'outside_company_model')))
 console.log('Verified the exact symbol list in the simulated queue and full site audit',run)
 if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(saved))
}
await db.close()
console.log('Instrument backfill, listing refresh, and repeat application passed')
