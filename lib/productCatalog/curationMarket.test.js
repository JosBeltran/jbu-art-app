import test from 'node:test'
import assert from 'node:assert/strict'
import {templateMarket,sharedTemplatePath} from '../curation/shareMarket.js'

const variant={id:'variant',artworkId:'art',countries:['US'],
  priceBooks:[{id:'usa',status:'active',country:'US',currency:'USD',channel:'storefront'}],
  entries:[{product_variant_id:'variant',price_book_id:'usa',status:'active',amount_minor:3500}]}
const items=[{variantId:'variant',artworkId:'art'},{variantId:'variant',artworkId:'art'}]

test('a shared U.S. template takes priority over a Mexican browsing preference',()=>{
  assert.deepEqual(templateMarket({items,country:'US'},[variant],null,'MX'),{country:'US',currency:'USD',total:7000})
  assert.deepEqual(templateMarket({items},[variant],null,'MX'),{country:'US',currency:'USD',total:7000})
  assert.equal(sharedTemplatePath('example','US','en'),'/curation/example?country=US&lang=en')
})

test('honors an explicit country and withholds a total when pieces cannot ship there',()=>{
  assert.deepEqual(templateMarket({items,country:'US'},[variant],'MX','US'),{country:'MX',currency:'MXN',total:null})
  assert.equal(templateMarket({items:[...items,{variantId:'missing',artworkId:'different'}]},[variant],'US','MX').total,null)
})
