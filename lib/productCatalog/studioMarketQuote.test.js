import test from 'node:test'
import assert from 'node:assert/strict'
import {catalogService} from './service.js'
import {gelatoAdapter} from './providers.js'

const uid='framed_canvas_wood_w14xt32-mm_500x700-mm_ver_black_552x752-mm_wood-fsc-2-cm_canvas_4-0_canvas-mounting'
const other=uid.replace('black','natural')
async function run(country,currency,fail,missing=false) {
  const calls=[],stored=[]
  const targets=[uid,uid,other].map((uid,i)=>({uid,variant_id:String(i),mapping_id:i,candidate_id:i}))
  const db={
    rpc:()=>({data:targets}),
    from(table){
      if(table==='price_books') return {select:()=>({eq:()=>({maybeSingle:()=>({data:{country,currency,status:'active',channel:'storefront'}})})})}
      assert.equal(table,'provider_quotes')
      return {insert(rows){
        stored.push(...rows)
        return {select:()=>({data:rows.map(row=>({...row,id:'q'+row.options.variantId}))})}
      }}
    },
  }
  const api=gelatoAdapter('fixture',async (url,options)=>{
    if(url.includes('/products/')){
      const productUid=url.includes(uid)?uid:other
      return Response.json(missing?[]:[{productUid,country,currency,quantity:1,price:10}])
    }
    const body=JSON.parse(options.body)
    calls.push(body)
    if(fail && (fail!==400 || body.products.some(p=>p.productUid===other)))
      return Response.json({code:'INVALID_PRODUCT_UID',message:'private'},{status:fail})
    return Response.json({prices:[{productUid:uid,quantities:[{quantity:1,methods:[{type:'normal',hasFlatRate:true,minPrice:3}]}]}]})
  })
  const rows=await catalogService(db,'actor',()=>api).quoteStudioMarket({productId:'p',bookId:'b',variantIds:['0','1','2']})
  assert.ok(calls.every(call=>call.country===country && call.currency===currency))
  assert.ok(!JSON.stringify(rows).includes('private'))
  return {rows,calls,stored}
}

for(const [country,currency] of [['MX','MXN'],['US','USD']]){
  test(country+' isolates rejected products and shares rates across borders',async()=>{
    const {rows,calls,stored}=await run(country,currency,400)
    assert.deepEqual(calls.map(c=>c.products.length),[2,1,1])
    assert.deepEqual(stored.map(r=>r.options.variantId),['0','1'])
    assert.deepEqual(rows.map(r=>r.status),['quoted','quoted','unavailable'])
    assert.equal(rows[2].manufacturingMinor,1000)
    assert.equal(rows[2].shippingIssue,'product')
    assert.equal(rows[2].quoteId,undefined)
  })
}
for(const status of [403,429,503]){
  test('no fanout on '+status,async()=>{
    const {rows,calls,stored}=await run('MX','MXN',status)
    assert.equal(calls.length,1)
    assert.equal(stored.length,0)
    assert.ok(rows.every(row=>row.manufacturingMinor===1000 && row.shippingMinor===null && !row.quoteId))
  })
}
test('shipping alone cannot create a quote',async()=>{
  const {rows,stored}=await run('US','USD',null,true)
  assert.equal(rows[0].shippingMinor,300)
  assert.equal(rows[0].manufacturingMinor,null)
  assert.equal(stored.length,0)
})
