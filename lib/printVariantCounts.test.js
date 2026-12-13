import test from 'node:test'
import assert from 'node:assert/strict'
import {printVariantCounts,readPrintVariantCounts} from './printVariantCounts.js'

const row=(id,print='five',product='wood',status='active',parent='published')=>({
  id,artwork_print_id:print,status,products:{id:product,title_es:product,status:parent},
})

test('distinct products and variants are scoped to each print, including zero counts',()=>{
  const results=printVariantCounts(['five','ten','empty'],[
    row(1),row(1),row(2),row(3,'five','canvas','draft'),row(4,'ten'),row(5,null),
  ])
  assert.equal(results.five.total,3)
  assert.equal(results.five.active,2)
  assert.equal(results.five.draft,1)
  assert.deepEqual(results.five.products.map(p=>p.total),[2,1])
  assert.equal(results.ten.total,1)
  assert.equal(results.empty.total,0)
})
test('archived parent takes precedence and ready stays distinct',()=>{
  const {five}=printVariantCounts(['five'],[row(1,'five','old','active','archived'),row(2,'five','wood','archived'),row(3,'five','wood','ready')])
  assert.deepEqual([five.active,five.archived,five.ready,five.total],[0,2,1,3])
})
test('reads all pages and rejects partial counts on errors',async()=>{
  const data=Array.from({length:1050},(_,i)=>row(i))
  const db={from(){return this},select(){return this},in(){return this},order(){return this},
    range(start,end){return {data:data.slice(start,end+1)}}}
  assert.equal((await readPrintVariantCounts(db,['five'])).five.total,1050)
  db.range=start=>start ? {error:new Error('unavailable')} : {data:data.slice(0,500)}
  await assert.rejects(readPrintVariantCounts(db,['five']),/unavailable/)
})
