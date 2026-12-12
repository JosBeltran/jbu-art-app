import assert from 'node:assert/strict'
import test from 'node:test'
import {registerHooks} from 'node:module'
import {trackingToken} from './orderTrackingAccess.server.js'

process.env.ORDER_TRACKING_SECRET='fixture-order-tracking-secret'
const orderId='aa000000-0000-4000-8000-000000000001'
const checkoutId='aa000000-0000-4000-8000-000000000002'
let allowed=true
let pending=false
globalThis.orderTrackingFixture={
  rpc:async(name)=>({data:name==='consume_order_tracking_attempt' ? allowed : null}),
  from(table) {
    const rows={
      orders:{id:orderId,buyer_email:'buyer@example.test',payment_status:'PAID',charged_currency:'USD',charged_amount:45,
        fx_usd_per_mxn:.05,shipping_amount:5,shipping_currency:'USD',shipping_address:{line1:'private'}},
      fine_art_checkouts:{order_id:pending?null:orderId},
      order_items:[{id:'item',unit_price_mxn:800,quantity:1,title_snapshot:'Print',commercial_kind:'OPEN_EDITION',
        catalog_configuration_snapshot:{amountMinor:4000,attributes:[{code:'paper',value:'Cotton'}],supplierConfiguration:['private']}}],
      catalog_fulfillment_jobs:[{order_item_id:'item',provider_status:'shipped',public_shipments:[
        {carrier:'A',number:'1',url:'https://example.test/a'},{carrier:'B',number:'2',url:'javascript:alert(1)'},
      ]}],
    }[table]
    return {select(){return this},eq(){return this},maybeSingle:async()=>({data:rows}),then(resolve){resolve({data:rows})}}
  },
}
const hook=registerHooks({resolve(specifier,context,next){
  if(specifier==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
  if(specifier==='@/lib/offersAuth')return {url:'data:text/javascript,export const serviceClient=()=>globalThis.orderTrackingFixture',shortCircuit:true}
  if(specifier.startsWith('@/'))return next(new URL('../'+specifier.slice(2)+'.js',import.meta.url).href,context)
  return next(specifier,context)
}})
const route=await import('../app/api/track-order/route.js')
const {printOrderEmail}=await import('./emails/orderPrintNotifications.server.js')
hook.deregister()
const send=body=>route.POST(new Request('https://example.test/api/track-order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}))

test('number and verified purchase email, or a signed checkout token, allow redacted multi-package tracking',async()=>{
  const matched=await send({number:orderId,email:' BUYER@EXAMPLE.TEST '})
  assert.equal(matched.status,200)
  const {order}=await matched.json()
  assert.deepEqual(order.shipments.map(row=>row.number),['1','2'])
  assert.equal(order.shipments[1].url,null)
  assert.equal(order.shippingMinor,500)
  assert.equal(order.items[0].price,40)
  assert.doesNotMatch(JSON.stringify(order),/private|buyer@example/)
  const mail=printOrderEmail(order,'https://example.test/track','paid','en')
  assert.doesNotMatch(mail.html,/Discount/)
  const discounted=printOrderEmail({...order,subtotal:40,discount:12,code:'JBU30',total:33},'https://example.test/track','paid','en')
  assert.match(discounted.html,/Subtotal.*40.00.*Discount JBU30.*12.00.*Total paid.*33.00/)
  assert.match(mail.html,/Cotton/)
  assert.match(mail.html,/USD/)
  assert.doesNotMatch(mail.html,/certificate|ownership|private/i)
  assert.equal((await send({token:trackingToken('checkout',checkoutId)})).status,200)
})

test('number alone, another email, a bad token and excess attempts are denied',async()=>{
  assert.equal((await send({number:orderId})).status,404)
  assert.equal((await send({number:orderId,email:'other@example.test'})).status,404)
  assert.equal((await send({token:trackingToken('order',orderId)+'x'})).status,404)
  allowed=false
  assert.equal((await send({number:orderId,email:'buyer@example.test'})).status,429)
  pending=true
  assert.equal((await send({token:trackingToken('checkout',checkoutId)})).status,202)
})
