import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
await db.exec(`create role anon;create role authenticated;create role service_role;
create table securities_universe(symbol text primary key,is_active boolean,asset_type text);
create table technicals(symbol text,market_cap numeric,updated_at timestamptz);
create table fundamentals(symbol text,sector text,updated_at timestamptz);
create table valuations(ticker text primary key,as_of timestamptz,result jsonb);
create schema net;create schema cron;
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns int language sql as 'select 1';
create function cron.schedule(text,text,text) returns int language sql as 'select 1';`)
// Offline fixture. Requires @electric-sql/pglite in the test environment.
await db.exec(`insert into securities_universe select 'T'||i,true,'stock' from generate_series(1,6050) i;
insert into securities_universe values ('AAPL',true,'stock'),('AMD',true,'stock'),
('MSFT',true,'stock'),('NVDA',true,'stock'),('ETF',true,'etf'),('OLD',false,'stock')`)
for(const f of fs.readdirSync('supabase/migrations').filter(x=>x.includes('_target_')&&x.startsWith('20261223')).sort())await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'))
const start=fs.readFileSync('scripts/start-validation.sql','utf8'), report=fs.readFileSync('scripts/validation-release.sql','utf8')
const cut=[new Date(Date.now()-60000).toISOString()]
const q=async sql=>(await db.query(sql,cut)).rows
await db.exec(`update target_checks set due_at=now()+interval '1 day',status='evaluated',attempted_at=now()-interval '2 hours';
update target_checks set status='running',lease=gen_random_uuid() where symbol='AAPL';
update target_checks set status='dispatched',ticket=gen_random_uuid() where symbol='MSFT';
delete from target_checks where symbol='AMD';
update target_checks set attempted_at=now(),completed_at=now(),status='provider_error' where symbol='NVDA';`)
const first=await q(start);console.log(first)
assert.equal(+first[0].newly_scheduled,6051)
assert.equal(+(await q(start))[0].newly_scheduled,0)
assert.equal((await db.query("select symbol from target_checks where due_at>now() and (lease is not null or ticket is not null)")).rows.length,2)
assert.equal(+(await q(report)).find(x=>x.outcome==='awaiting_new_pass').securities,6053)
await db.exec(`insert into valuations values ('AMD',now(),'{"listed_peers_version":1,"engine_version":"valuation-v5.2","target_revision":"balanced-1","review":{"required":false},"peer_target_12m":120}');
update target_checks set attempted_at=now(),completed_at=now(),status='evaluated',sample_mean=100,sample_date=current_date where symbol='AMD';`)
const good=(await q(report)).find(x=>x.outcome==='within_25pct')
assert.equal(+good.sample_comparisons,1)
assert.equal(+good.consensus_comparisons,0)
const readiness=fs.readFileSync('scripts/site-readiness.sql','utf8')
const screen=async()=>Object.fromEntries((await db.query(readiness)).rows.map(r=>[r.outcome,+r.listings]))
assert.deepEqual(await screen(),{missing:6053,outside_company_model:1,verify_snapshot:1})
await db.exec(`update valuations set result=result||'{"ticker":"AMD","price":{"value":100},"balanced_12m":{"target":112,"analyst_weight":0.4},"analyst":{"targets":{"mean":100}}}'::jsonb`)
assert.equal((await screen()).screen_pass,1)
await db.exec(`update valuations set result=jsonb_set(result,'{balanced_12m,target}','115')`)
assert.equal((await screen()).invalid_blend,1)
await db.exec(`update valuations set result=jsonb_set(result,'{review,required}','true')`)
assert.equal((await screen()).check_review,1)
await db.exec("update valuations set result='{}'")
assert.equal(+(await q(report)).find(x=>x.outcome==='unverified_snapshot').securities,1)
console.log("Queue, lease, timestamp, revision and benchmark checks passed")
const {testNewsPriority}=await import("./test-news-priority.mjs")
await testNewsPriority(db,fs,assert)
const {testDaily}=await import("./test-daily-budget.mjs")
await testDaily(db,fs,assert)
const {testArchive}=await import("./test-forecast-archive.mjs")
await testArchive(db,fs,assert)
const {testCold}=await import("./test-cold-validation.mjs")
await testCold(db,fs,assert)
await db.close()
