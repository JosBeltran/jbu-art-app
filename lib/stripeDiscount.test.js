import test from 'node:test'
import assert from 'node:assert/strict'
import {catalogAmounts,settled,stageDiscount} from './stripeDiscount.js'
import {catalogProduct} from './productCatalog/stripeProduct.js'

for (const [currency,discount] of [['mxn',1000],['mxn',3000],['mxn',555],['usd',250],['usd',10000],['mxn',0]]) {
  test(currency+' discount '+discount,async()=>{
    const total=10000-discount
    const session={id:'cs_test_1',mode:'payment',status:'complete',payment_status:total?'paid':'no_payment_required',
      currency,metadata:{fx_usd_per_mxn:'0.05'},amount_subtotal:10000,amount_total:total,
      discounts:[{promotion_code:'promo_1'}],total_details:{amount_discount:discount,amount_shipping:0}}
    const lines=[4000,6000].map(amount=>({currency,amount_subtotal:amount,
      amount_total:amount-discount*amount/10000,amount_discount:discount*amount/10000}))
    assert.ok(settled(session))
    assert.equal(catalogAmounts(session,lines).total,10000)
    const db={from:()=>({upsert:(row,options)=>{
      assert.equal(options.ignoreDuplicates,true)
      assert.equal(row.total,total)
      assert.equal(row.code,'JBU')
      return {}
    }})}
    const receipt=await stageDiscount(db,{promotionCodes:{retrieve:async()=>({code:'JBU'})}},session)
    if(!discount) return assert.equal(receipt,null)
    assert.equal(receipt.discount,discount)
    assert.throws(()=>catalogAmounts({...session,amount_total:total+1},lines))
    assert.throws(()=>catalogAmounts(session,[{...lines[0],amount_discount:0},lines[1]]))
    assert.equal(settled({...session,payment_status:'no_payment_required',status:'open'}),false)
    assert.equal(settled({...session,payment_status:'unpaid'}),false)
  })
}

test('Dashboard product ID survives price changes and rejects conflicting metadata',async()=>{
  let saved
  const products={
    async retrieve(){if(!saved) throw Object.assign(new Error(),{code:'resource_missing'});return saved},
    async create(data){saved={...data,active:true};return saved},
  }
  const item={variantId:'a-b',title:'Print',image:'https://example.test/art'}
  const id=await catalogProduct({products},item)
  assert.equal(await catalogProduct({products},{...item,amountMinor:120}),id)
  saved.metadata.catalog_variant_id='other'
  await assert.rejects(catalogProduct({products},item),/mismatch/)
})
