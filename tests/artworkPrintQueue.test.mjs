import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {masterState,runMasterJob} from '../lib/printMasterJobs.server.js'

test('the saved file wins over a lost response and expired work becomes retryable',()=>{
  const now=Date.now()
  const lease={production_status:'MASTER_GENERATING',master_lease_until:new Date(now+5000).toISOString()}
  assert.equal(masterState(lease,null,now).state,'running')
  assert.equal(masterState(lease,null,now+6000).error,'master_interrupted')
  assert.equal(masterState(null,{state:'queued',queued_at:new Date(now-1900000).toISOString()},now).state,'failed')
  assert.equal(masterState({production_file_path:'saved'},{state:'running'}).state,'done')
  assert.equal(masterState({revision_id:'b'},{revision_id:'a',state:'failed'}).state,'idle')
})

test('the worker forwards the confirmed preview to the existing renderer once and fences completion',async()=>{
  const job={attempt:'attempt',print_id:'print',revision_id:null,requested_by:'admin',preview_key:'preview'}
  const filters={},writes=[]
  const db={rpc:async()=>({data:[job]}),from(table){
    return {select(){return this},eq(key,value){filters[key]=value;return this},
      maybeSingle:async()=>({data:table==='artwork_prints'?{id:'print'}:null}),
      update(value){writes.push(value);return this}}
  }}
  let calls=0
  await runMasterJob(db,{},null,async(db,print,current,actor,options)=>{
    calls++
    assert.equal(actor,'admin')
    assert.equal(options.confirm,true)
    assert.equal(options.key,'preview')
  })
  assert.equal(calls,1)
  assert.equal(writes[0].state,'done')
  assert.equal(filters.attempt,job.attempt)
  assert.equal(filters.state,'running')
})

test('queue is private, deduplicates saves, reclaims expired work and refuses stale revisions',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table artwork_prints(id uuid primary key);
    create table print_asset_generations(print_id uuid,revision_id uuid,is_current boolean,
      production_status text,master_lease_until timestamptz,production_file_path text);
    insert into artwork_prints values(gen_random_uuid());`)
  await db.exec(await readFile(new URL('../supabase/migrations/20270125_artwork_print_master_jobs.sql',import.meta.url),'utf8'))
  const query=async sql=>(await db.query(sql)).rows
  const enqueue=()=>query("select enqueue_print_master(id,null,gen_random_uuid(),repeat('a',64)) state from artwork_prints")
  assert.equal((await query("select has_function_privilege('authenticated','next_print_master_job(uuid)','execute') allowed"))[0].allowed,false)
  await Promise.all([enqueue(),enqueue()])
  assert.equal((await query('select * from print_master_jobs')).length,1)
  assert.deepEqual(await query('select * from next_print_master_job(gen_random_uuid())'),[])
  const [first]=await query('select * from next_print_master_job()')
  assert.equal(first.state,'running')
  assert.equal((await enqueue())[0].state,'running')
  assert.deepEqual(await query('select * from next_print_master_job()'),[])
  await db.exec("update print_master_jobs set expires_at=now()-interval '1 second'")
  assert.deepEqual(await query('select * from next_print_master_job()'),[])
  assert.equal((await query('select error_code from print_master_jobs'))[0].error_code,'master_interrupted')
  await enqueue()
  const [retry]=await query('select * from next_print_master_job()')
  assert.notEqual(retry.attempt,first.attempt)
  await db.exec("insert into print_asset_generations select id,gen_random_uuid(),true,'PREVIEW_ONLY',null,null from artwork_prints")
  await assert.rejects(enqueue(),/layout_changed/)
  await db.exec("update print_asset_generations set production_file_path='saved'")
  assert.equal((await enqueue())[0].state,'done')
})
