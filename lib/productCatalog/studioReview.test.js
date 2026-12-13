import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStudioRows} from './studioReview.js'
import {wallArtGroup} from './wallArt.js'
const row={artworkPrintId:'p',provider:'gelato',externalId:'x',variantId:'u',configuration:{a:'a',b:'b'}}
const prints=[{id:'p',is_active:true},{id:'p10',is_active:true},{id:'old',is_active:false}]
const v={id:'v',sku:'sku',product_id:'parent',status:'active',artwork_print_id:'p',allowed_countries:['MX'],
  products:{status:'published',artist_profile_id:'owner'},provider_product_mappings:[{provider_code:'gelato',external_id:'x',external_variant_id:'u',external_configuration:{b:'b',a:'a'}}],
  product_variant_attribute_values:[{attribute_code:'size'},{attribute_code:'commercial_family'}],
  price_book_entries:[{status:'active',price_books:{status:'active',country:'MX',channel:'storefront'}}]}
test('Studio separates borders, provider configuration and inactive specs',()=>{
  const rows=[row,row,{...row,artworkPrintId:'p10'},{...row,artworkPrintId:'old'},{...row,configuration:{}}]
  assert.deepEqual(reviewStudioRows(rows,prints,[v],'MX').map(x=>x.status),['existing','repeated','new','inactive','new'])
})
test('same UID in another market links to the parent instead of creating another product',()=>{
  const [r]=reviewStudioRows([row],prints,[v],'US')
  assert.equal(r.status,'incomplete')
  assert.equal(r.matches[0].productId,'parent')
  assert.equal(r.matches[0].missingMarket,true)
  assert.equal(reviewStudioRows([row],prints,[v,v],'MX')[0].status,'conflict')
  assert.deepEqual(reviewStudioRows([row],prints,[v],'MX','other')[0],{status:'conflict',matches:[]})
  assert.equal(reviewStudioRows([row],prints,[{...v,status:'archived'}],'MX')[0].status,'new')
})
test('a flyer does not become a poster through its catalog',()=>{
  assert.equal(wallArtGroup({category:'posters',externalId:'flyers_pf_a4_pt_170-gsm-uncoated_cl_4-0_ver'}),null)
})
