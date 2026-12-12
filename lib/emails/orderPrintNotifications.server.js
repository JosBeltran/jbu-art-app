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
  const date=order.date && new Intl.DateTimeFormat(lang==='en'?'en-US':'es-MX',{dateStyle:'medium',timeZone:'America/Mexico_City'}).format(new Date(order.date))
  const rows=order.items.map(item=>'<li>'+
    (item.image && /^https:\/\//i.test(item.image)?'<img width="70" alt="" src="'+escape(item.image)+'"> ':'')+
    '<strong>'+escape(item.title)+'</strong>'+ (item.version && item.version!==item.title?' · '+escape(item.version):'')+
    ' · '+escape(item.details.join(' · '))+' · '+escape(item.quantity)+' × '+money(item.price)+(event==='paid' && item.certificateEligible ? ' · '+t('Pieza elegible para certificado','This item is eligible for a certificate') : '')+'</li>').join('')
  const shipments=order.shipments.map(row=>'<li>'+escape([row.carrier,row.number].filter(Boolean).join(' · '))+
    (row.url?' · <a href="'+escape(row.url)+'">'+t('Rastrear paquete','Track shipment')+'</a>':'')+'</li>').join('')
  return {subject:headings[event],html:'<h1>'+headings[event]+'</h1><p>'+
    t('Número de orden','Order number')+' '+escape(order.id)+'</p>'+
    (date?'<p>'+t('Fecha de compra','Purchase date')+' · '+escape(date)+'</p>':'')+
    (event==='paid'?'<p>'+t('Gracias por tu compra. Consulta el avance de la preparación y el envío en el seguimiento de tu pedido.',
      'Thank you for your purchase. Track preparation and shipping from your order page.')+'</p>':'')+
    '<ul>'+rows+'</ul>'+
    (order.discount>0?'<p>Subtotal '+money(order.subtotal)+'</p><p>'+t('Descuento','Discount')+' '+escape(order.code)+' −'+money(order.discount)+'</p>':'')+
    (order.shippingMinor!=null?'<p>'+t('Envío','Shipping')+' '+money(order.shippingMinor/100)+'</p>':'')+
    '<p>'+t('Total pagado','Total paid')+' '+money(order.total)+'</p>'+
    (shipments?'<ul>'+shipments+'</ul>':'')+
    '<p><a href="'+escape(url)+'">'+t('Consultar tu pedido','Track your order')+'</a></p>'}
}

export async function notifyPrintOrder(db,id,{event='paid',lang='es',testMode=false,eventKey=event}={}) {
  if (process.env.DISABLE_TRANSACTIONAL_EMAILS==='true') return {status:'disabled'}
  if (testMode && process.env.SEND_GUEST_PRINT_TEST_EMAILS!=='true') return {status:'test_email_disabled'}
  const result=await readOrderTracking(db,id)
  if (!result?.email || !result.view.items.some(item=>item.kind==='OPEN_EDITION') || result.view.payment!=='PAID')
    return {status:'not_eligible'}
  if (!process.env.RESEND_API_KEY) throw new Error('email_provider_not_configured')
  const {data:claimed,error}=await db.rpc('claim_order_print_notification',{_order:id,_event:eventKey})
  if (error) throw error
  if (!claimed) return {status:'already_sent_or_in_progress'}
  const resend=new Resend(process.env.RESEND_API_KEY)
  let messageId
  let reason='provider_request_failed'
  try {
    const url=secureTrackingUrl(trackingToken('order',id),lang)
    const {data,error:sendError}=await resend.emails.send({
      from:process.env.RESEND_FROM_EMAIL || 'JBU <notifications@josuebeltranuresti.com>',
      ...(process.env.RESEND_REPLY_TO_EMAIL ? {replyTo:process.env.RESEND_REPLY_TO_EMAIL} : {}),
      to:[result.email],...printOrderEmail(result.view,url,event,lang),
    },{idempotencyKey:'print-order/'+id+'/'+eventKey})
    if (sendError || !data?.id) {
      if (/^[a-z0-9_]{1,64}$/i.test(sendError?.name || '')) reason=sendError.name
      throw new Error(reason)
    }
    messageId=data.id
  } catch {
    const failure=await db.from('order_print_notifications').update({lease_until:new Date().toISOString(),last_error:reason})
      .eq('order_id',id).eq('event_key',eventKey).is('sent_at',null)
    if (failure.error) throw failure.error
    throw new Error('print_order_email_failed:'+reason)
  }
  const {error:markError}=await db.from('order_print_notifications')
    .update({sent_at:new Date().toISOString(),provider_message_id:messageId,last_error:null})
    .eq('order_id',id).eq('event_key',eventKey).is('sent_at',null)
  if (markError) throw markError
  return {status:'accepted'}
}
