import { catalogAmounts } from '@/lib/stripeDiscount'
import { deliverNotificationEmails } from '@/lib/notifications.server'
import { createClient } from '@supabase/supabase-js'
import { mxnFulfillment } from '@/lib/stripeCharge'
import { isPaidCheckoutSession, validatePaidOpenPrintLines } from '@/lib/guestPrintPayment'
import {notifyPrintOrder} from '@/lib/emails/orderPrintNotifications.server'

const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

export async function processGuestOpenPrintWebhook(event, stripe, productSession = event.data.object) {
  const session = event.data.object
  if (!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) return { received: true }
  if (!isPaidCheckoutSession(session)) return { received: true, unpaid: true }
  const checkoutId = session.metadata?.guest_checkout_id
  if (!/^[0-9a-f-]{36}$/i.test(checkoutId || '')) throw new Error('guest_checkout_invalid')
  const sb = db()
  const { data: checkout, error } = await sb.from('guest_open_print_checkouts').select('*').eq('id', checkoutId).single()
  if (error || !checkout || checkout.stripe_session_id !== session.id) throw new Error('guest_checkout_binding_mismatch')
  const items = checkout.items
  const lines = await stripe.checkout.sessions.listLineItems(session.id, { limit: 100 })
  if (!Array.isArray(items) || items.length !== lines.data.length || lines.has_more) throw new Error('guest_print_lines_mismatch')
  const gross = catalogAmounts(productSession,lines.data)
  const charge = mxnFulfillment({...productSession,amount_total:gross.total},gross.lines)
  const validated = validatePaidOpenPrintLines(
    items, gross.lines, charge.charge, gross.total,
  )
  const shipping = session.collected_information?.shipping_details?.address ||
    session.shipping_details?.address || session.customer_details?.address || {}
  const email = session.customer_details?.email || session.customer_email
  const { data: fulfilled, error: rpcError } = await sb.rpc('fulfill_guest_open_print_checkout', {
    _checkout: checkout.id, _session: session.id,
    _intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null,
    _email: email, _name: session.customer_details?.name || null,
    _phone: session.customer_details?.phone || null,
    _shipping: shipping, _total_mxn: validated.totalMxn,
    _charged_currency: charge.charge.currency.toUpperCase(),
    _charged_amount: (session.amount_total + (session.total_details?.amount_discount ?? 0)) / 100,
    _fx: charge.charge.usdPerMxn || null,
  })
  if (rpcError || !fulfilled?.order_id) throw new Error(rpcError?.message || 'guest_print_fulfillment_failed')

  if (items.some(item => item.revision_id)) await Promise.allSettled([deliverNotificationEmails(sb, fulfilled.order_id)])

  const customer=typeof session.customer==='string' ? session.customer : session.customer?.id
  if (customer) {
    const {error:referenceError}=await sb.from('orders').update({stripe_customer_id:customer})
      .eq('id',fulfilled.order_id).is('stripe_customer_id',null)
    if(referenceError)throw referenceError
  }
  await notifyPrintOrder(sb,fulfilled.order_id,{lang:session.metadata?.jbu_language || session.locale,testMode:session.livemode===false})
  const sent=await sb.from('order_print_notifications').select('sent_at').eq('order_id',fulfilled.order_id).eq('event_key','paid').maybeSingle()
  if(sent.data?.sent_at)await sb.from('guest_open_print_checkouts')
    .update({email_state:'SENT',email_sent_at:sent.data.sent_at,email_lease_until:null,email_last_error:null}).eq('id',checkout.id)
  return { received: true, guest_open_prints: true, duplicate: Boolean(fulfilled.existing) }
}
