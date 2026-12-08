import 'server-only'
import {Resend} from 'resend'
import {readOrderTracking,secureTrackingUrl} from '../orderTracking.server.js'
import {trackingToken} from '../orderTrackingAccess.server.js'

const escape=value=>String(value ?? '').replace(/[&<>"']/g,char=>(
  {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]
))

export function printOrderEmail(order,url,event,lang) {
  const t=(es,en)=>lang==='en'?en:es
  const headings={
    paid:t('Pago confirmado para tu pedido JBU','Payment confirmed for your JBU order'),
    shipped:t('Se confirmó un envío de tu pedido JBU','A shipment for your JBU order was confirmed'),
    delivered:t('Se confirmó la entrega de un envío JBU','A shipment from your JBU order was delivered'),
  }
  const money=value=>escape(new Intl.NumberFormat(lang==='en'?'en-US':'es-MX',{style:'currency',currency:order.currency,currencyDisplay:'code'}).format(value))
  const rows=order.items.map(item=>'<li>'+
    (item.image && /^https:\/\//i.test(item.image)?'<img width="70" alt="" src="'+escape(item.image)+'"> ':'')+
    '<strong>'+escape(item.title)+'</strong>'+ (item.version && item.version!==item.title?' · '+escape(item.version):'')+
    ' · '+escape(item.details.join(' · '))+' · '+escape(item.quantity)+' × '+money(item.price)+'</li>').join('')
  const shipments=order.shipments.map(row=>'<li>'+escape([row.carrier,row.number].filter(Boolean).join(' · '))+
    (row.url?' · <a href="'+escape(row.url)+'">'+t('Rastrear paquete','Track shipment')+'</a>':'')+'</li>').join('')
  return {subject:headings[event],html:'<h1>'+headings[event]+'</h1><p>'+
    t('Número de orden','Order number')+' '+escape(order.id)+'</p><ul>'+rows+'</ul>'+
    (order.shippingMinor!=null?'<p>'+t('Envío','Shipping')+' '+money(order.shippingMinor/100)+'</p>':'')+
    '<p>'+t('Total pagado','Total paid')+' '+money(order.total)+'</p>'+
    (shipments?'<ul>'+shipments+'</ul>':'')+
    '<p><a href="'+escape(url)+'">'+t('Consultar tu pedido','Track your order')+'</a></p>'}
}

export async function notifyPrintOrder(db,id,{event='paid',lang='es',testMode=false,eventKey=event}={}) {
  if (process.env.DISABLE_TRANSACTIONAL_EMAILS==='true' ||
      (testMode && process.env.SEND_GUEST_PRINT_TEST_EMAILS!=='true') || !process.env.RESEND_API_KEY) return
  const result=await readOrderTracking(db,id)
  if (!result?.email || !result.view.items.some(item=>item.kind==='OPEN_EDITION') || result.view.payment!=='PAID') return
  const {data:claimed,error}=await db.rpc('claim_order_print_notification',{_order:id,_event:eventKey})
  if (error) throw error
  if (!claimed) return
  const resend=new Resend(process.env.RESEND_API_KEY)
  const url=secureTrackingUrl(trackingToken('order',id),lang)
  const {error:sendError}=await resend.emails.send({
    from:process.env.RESEND_FROM_EMAIL || 'JBU <notifications@josuebeltranuresti.com>',
    to:[result.email],...printOrderEmail(result.view,url,event,lang),
  },{idempotencyKey:'print-order/'+id+'/'+eventKey})
  if (sendError) {
    await db.from('order_print_notifications').update({lease_until:new Date().toISOString()})
      .eq('order_id',id).eq('event_key',eventKey).is('sent_at',null)
    throw new Error('print_order_email_failed')
  }
  const {error:markError}=await db.from('order_print_notifications').update({sent_at:new Date().toISOString()})
    .eq('order_id',id).eq('event_key',eventKey)
  if (markError) throw markError
}
