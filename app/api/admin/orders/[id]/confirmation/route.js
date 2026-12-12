import { settled } from '@/lib/stripeDiscount'
import Stripe from 'stripe'
import {requireCertificateAdmin,serviceClient,HttpError} from '@/lib/certificates/adminAuth.server'
import {notifyPrintOrder} from '@/lib/emails/orderPrintNotifications.server'
import {isPrintId} from '@/lib/printManager'

async function run(request,params,action) {
  try {
    await requireCertificateAdmin(request)
    const {id}=await params
    if (!isPrintId(id)) throw new HttpError(400,'invalid_order')
    const db=serviceClient()
    const {data:order,error}=await db.from('orders').select('id,buyer_email,stripe_session_id,payment_status,status').eq('id',id).maybeSingle()
    if (error) throw error
    if (!order) throw new HttpError(404,'order_not_found')
    return Response.json(await action(db,order),{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    if (!(error instanceof HttpError)) console.error('[print confirmation]',error?.code || error?.message)
    return Response.json({error:error instanceof HttpError ? error.code : 'confirmation_unavailable'},
      {status:error instanceof HttpError ? error.status : 503,headers:{'Cache-Control':'private, no-store'}})
  }
}

export function GET(request,{params}) {
  return run(request,params,async (db,order)=>{
    const {data,error}=await db.from('order_print_notifications')
      .select('event_key,sent_at,attempt_count,last_attempt_at,last_error,provider_message_id,lease_until')
      .eq('order_id',order.id).eq('event_key','paid').maybeSingle()
    if (error) throw error
    return {recipient:order.buyer_email,notification:data}
  })
}

export function POST(request,{params}) {
  return run(request,params,async (db,order)=>{
    if (order.payment_status!=='PAID' || order.status==='CANCELLED' || !/^cs_(test|live)_/.test(order.stripe_session_id || ''))
      throw new HttpError(409,'order_not_eligible')
    const session=await new Stripe(process.env.STRIPE_SECRET_KEY).checkout.sessions.retrieve(order.stripe_session_id)
    if (!settled(session))
      throw new HttpError(409,'order_not_eligible')
    return notifyPrintOrder(db,order.id,{testMode:session.livemode===false,lang:session.metadata?.jbu_language || session.locale})
  })
}
