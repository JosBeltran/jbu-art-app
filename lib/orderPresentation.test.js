import test from 'node:test'
import assert from 'node:assert/strict'
import {certificateEligible,openPrintOrder,orderPrintDetails,fulfillmentStage} from './orderPresentation.js'
import {verifyTrackingToken,trackingToken} from './orderTrackingAccess.server.js'

test('certificate actions are per item and exclude historical open edition orders',()=>{
  const original={product_type_snapshot:'ORIGINAL'}
  const open={product_type_snapshot:'PRINT',catalog_configuration_snapshot:{editionType:'OPEN'}}
  const oldOpen={product_type_snapshot:'OPEN_PRINT'}
  const limited={product_type_snapshot:'PRINT',physical_edition_unit_id:'unit'}
  assert.deepEqual([original,open,oldOpen,limited].map(certificateEligible),[true,false,false,true])
  assert.equal(openPrintOrder([open,oldOpen]),true)
  assert.equal(openPrintOrder([open,original]),false)
})
test('paid print details and production stage use snapshots and explicit statuses',()=>{
  assert.deepEqual(orderPrintDetails({catalog_configuration_snapshot:{attributes:[
    {code:'size',value:'A4'},{code:'paper',value:'Cotton'},{code:'jbu_border',value:'5%'},
  ]}}),['A4','Cotton','5%'])
  assert.equal(fulfillmentStage('completed'),'awaiting')
  assert.equal(fulfillmentStage('delivered'),'delivered')
  assert.equal(fulfillmentStage('reconciliation_required'),'exception')
})
test('order-tracking token binds the order or checkout and rejects tampering',()=>{
  process.env.ORDER_TRACKING_SECRET='fixture-key-only'
  const id='00000000-0000-0000-0000-000000000023'
  const token=trackingToken('checkout',id)
  assert.deepEqual(verifyTrackingToken(token),{scope:'checkout',id})
  assert.equal(verifyTrackingToken(token.replace('checkout','order')),null)
  assert.equal(verifyTrackingToken(token.replace(id,id.replace('23','24'))),null)
  assert.equal(verifyTrackingToken(token+'.extra'),null)
})
