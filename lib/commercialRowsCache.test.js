import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {cacheCommercialRows} from './commercialRowsCache.js'

function fixture(load){
  const entries=new Map()
  const read=cacheCommercialRows((key,loader)=>async id=>{
    const k=key+id
    if(!entries.has(k))entries.set(k,await loader(id))
    return entries.get(k)
  },load)
  return {read,entries}
}

test('large multilingual catalog round trips with prices and distinct artwork keys',async()=>{
  const rows=Array.from({length:1500},(_,id)=>({id,name:'Lámina · México '.repeat(180),
    entries:[{amount_minor:328220,valid_to:'2027-01-01'}]}))
  assert.ok(Buffer.byteLength(JSON.stringify(rows))>3754956)
  let calls=0
  const {read,entries}=fixture(async id=>{calls++;return id==='a'?rows:[]})
  assert.deepEqual(await read('a'),rows)
  assert.deepEqual(await read('a'),rows)
  assert.deepEqual(await read('b'),[])
  assert.equal(calls,2)
  for(const payload of entries.values())assert.ok(Buffer.byteLength(JSON.stringify({body:JSON.stringify(payload)}))<2*1024*1024)
})

test('incompressible rows bypass persistence without losing data or reloading',async()=>{
  const rows=[{image:randomBytes(1800000).toString('base64')}]
  let calls=0
  const {read,entries}=fixture(async()=>{calls++;return rows})
  assert.equal(await read('a'),rows)
  assert.equal(calls,1)
  assert.equal(entries.size,0)
})

test('a partial catalog error is passed to the caller and never cached',async()=>{
  const failure=Object.assign(new Error('partial'),{variants:[{id:1}]})
  const {read,entries}=fixture(async()=>{throw failure})
  await assert.rejects(read('a'),error=>error===failure)
  assert.equal(entries.size,0)
})
