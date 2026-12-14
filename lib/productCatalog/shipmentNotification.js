import {checked} from './service.js'
import {createHash} from 'node:crypto'
import {fulfillmentStage} from '../orderPresentation.js'

export async function notifyShipment(db,orderId,key,status,shipments){
  const stage=fulfillmentStage(status.status)
  if(['partial','shipped','delivered'].includes(stage)) {
    const event=stage==='partial'?'shipped':stage;
    const order=await checked(db.from('orders').select('stripe_session_id').eq('id',orderId).single())
    const hash=createHash('sha256').update(JSON.stringify(shipments.map(s=>s.number || s.url).sort())).digest('hex').slice(0,20)
    const {notifyPrintOrder}=await import('../emails/orderPrintNotifications.server.js')
    await notifyPrintOrder(db,orderId,{event,eventKey:event+'/'+key+'/'+hash,
      testMode:order.stripe_session_id?.startsWith('cs_test_')}).catch(error=>console.error('[print order notification]',error?.code || error?.name))
  }
}
