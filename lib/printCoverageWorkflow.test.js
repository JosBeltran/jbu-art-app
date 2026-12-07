import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COVERAGE_BORDERS, coverageHasGap, coverageStudioUrl, coverageMarketCounts, usualPrintPresentation } from './printCoverageWorkflow.js'
import { enableCoveragePrints } from './printCoverageWorkflow.server.js'

test('coverage requires the requested 5, 10 and 15 percent borders', () => {
  assert.deepEqual(COVERAGE_BORDERS,[5,10,15])
  const records=[5,10].map(border_value=>({finish:'FINE_ART',edition_type:'OPEN',size_code:'A2',border_unit:'percent',border_value,is_active:true,orientation:'portrait',preview_is_prepared:true,image_url:'/preview.webp'}))
  assert.equal(coverageHasGap({size:'A2',status:'active',records}),true)
  records.push({...records[0],border_value:15})
  assert.equal(coverageHasGap({size:'A2',status:'active',records}),false)
})
test('handoff keeps the exact artwork and selected MX/US country, using Gelato and usual preset', () => {
  for(const country of ['MX','US']) {
    const url=new URL(coverageStudioUrl('artwork / one',country),'https://example.test')
    assert.equal(url.searchParams.get('artwork'),'artwork / one')
    assert.equal(url.searchParams.get('country'),country)
    assert.equal(url.searchParams.get('provider'),'gelato')
    assert.equal(url.searchParams.get('preset'),'usual')
  }
  assert.throws(()=>coverageStudioUrl('art','ZZ'),/invalid_country/)
})
const book={country:'MX',status:'active',channel:'storefront'}
const entry={amount_minor:1000,status:'active',price_books:book}
const link={artwork_id:'art',products:{status:'published',product_variants:[{id:'v1',status:'active',price_book_entries:[entry,entry]}]}}
test('publication progress counts unique variants independently per country, not price rows',()=>{
  assert.deepEqual(coverageMarketCounts([link,link]),{art:{MX:1}})
  const us=structuredClone(link);us.products.product_variants[0].price_book_entries=[{...entry,price_books:{...book,country:'US'}}]
  assert.deepEqual(coverageMarketCounts([link,us]),{art:{MX:1,US:1}})
})
test('drafts, expired prices, restricted destinations and inactive books do not count as publication',()=>{
  for(const change of [x=>x.products.status='draft',x=>x.products.product_variants[0].status='draft',
    x=>x.products.product_variants[0].allowed_countries=['US'],x=>x.products.product_variants[0].price_book_entries.forEach(e=>e.valid_to='2020-01-01'),
    x=>x.products.product_variants[0].price_book_entries.forEach(e=>e.price_books.status='draft')]) {
    const row=structuredClone(link);change(row);assert.deepEqual(coverageMarketCounts([row]),{})
  }
})
test('usual selection includes unframed 200 uncoated, 250 archival and wood/aluminum frames only',()=>{
  const item={provider:'gelato',catalogId:'posters',id:'jbu:poster:200gsm-uncoated'}
  assert.equal(usualPrintPresentation(item),true)
  assert.equal(usualPrintPresentation({...item,id:'jbu:poster:250gsm-uncoated-offwhite-archival'}),true)
  assert.equal(usualPrintPresentation({...item,id:'jbu:poster:200gsm-coated-silk'}),false)
  for(const frame of ['wood','aluminum','aluminium']) assert.equal(usualPrintPresentation({provider:'gelato',family:'framed_print',filters:{FrameMaterial:[frame]}}),true)
  assert.equal(usualPrintPresentation({provider:'gelato',family:'wood',filters:{Material:['wood']}}),false)
})
test('archived photographs cannot be enabled, even if already flagged for prints',async()=>{
  for(const allows_prints of [false,true]) await assert.rejects(enableCoveragePrints({from(){throw new Error('must not write')}},{id:'photo',status:'ARCHIVED',allows_prints}),{code:'artwork_archived'})
})
test('enabling prints writes only allows_prints and must read back the affected artwork',async()=>{
  const writes=[]
  function db(data){const q={update(value){writes.push(value);return q},eq(){return q},neq(){return q},select(){return q},maybeSingle:async()=>({data})};return {from:()=>q}}
  assert.deepEqual(await enableCoveragePrints(db({id:'art',allows_prints:true}),{id:'art',status:'OWNED',allows_prints:false}),{allows_prints:true})
  assert.deepEqual(writes,[{allows_prints:true}])
  await assert.rejects(enableCoveragePrints(db(null),{id:'art',status:'OWNED',allows_prints:false}),{code:'activation_failed'})
})
test('existing work for the same artwork and country requires explicit confirmation before another session',async()=>{
  const {coverageNeedsNewSessionConfirmation}=await import('./printCoverageWorkflow.js')
  const sessions=[{artwork_id:'art',state:'drafted',criteria:{countries:['US']}}]
  assert.equal(coverageNeedsNewSessionConfirmation(sessions,'art','US'),true)
  assert.equal(coverageNeedsNewSessionConfirmation(sessions,'art','MX'),false)
  assert.equal(coverageNeedsNewSessionConfirmation(sessions,'other','US'),false)
  assert.equal(coverageNeedsNewSessionConfirmation([{...sessions[0],state:'archived'}],'art','US'),false)
})
