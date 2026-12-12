import { settled, stageDiscount, catalogAmounts } from '@/lib/stripeDiscount'
import {notifyPrintOrder} from '@/lib/emails/orderPrintNotifications.server'
import {orderItemKind} from '@/lib/orderPresentation'
import { invalidatePrintDetail } from '@/lib/printDetailCache.server'
import { completeFineArtCheckout } from '@/lib/productCatalog/commerceCheckout.server'
import { physicalCheckoutSelect, reconcilePhysicalHold } from '@/lib/physicalEditionRecovery.server'
import { bindCheckoutShipping } from '@/lib/checkoutShipping.server'
import { validateSessionShipping } from '@/lib/shippingPayment.server'
import { printCheckoutItem, resolveLegacyPrintSnapshots } from '@/lib/printCheckoutSnapshot.server'
import { deliverNotificationEmails } from '@/lib/notifications.server'
import { NextResponse } from 'next/server'
import { recordArtworkSold } from '@/lib/provenance'
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { sendOrderConfirmationEmail } from '@/lib/emails/sendEmail'
import { mxnFulfillment, pendingMxnAmount, chargedColumns } from '@/lib/stripeCharge'
import { processGuestOpenPrintWebhook } from '@/lib/guestOpenPrintFulfillment.server'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2023-10-16' })
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
)

// Registro de auditoría de la moneda cobrada; nunca bloquea un pedido ya creado.
async function recordCharged(orderId, session, charge) {
  const { error } = await supabase.from('orders').update(chargedColumns(session, charge)).eq('id', orderId)
  if (error) console.error('[payments] charged currency not recorded', { order: orderId, code: error.code })
}

async function recordStripeCustomer(orderId,session) {
  const customer=typeof session.customer==='string' ? session.customer : session.customer?.id
  if(!customer)return
  const {error}=await supabase.from('orders').update({stripe_customer_id:customer})
    .eq('id',orderId).is('stripe_customer_id',null)
  if(error)throw error
}

export async function POST(request) {
  const body = await request.text()
  const signature = request.headers.get('stripe-signature')

  let event
  try {
    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET)
  } catch (err) {
    console.error(`❌ Webhook Signature Error: ${err.message}`)
    return NextResponse.json({ error: `Webhook Error: ${err.message}` }, { status: 400 })
  }

  const keyMode = /^(?:sk|rk)_(test|live)_/.exec(process.env.STRIPE_SECRET_KEY || '')?.[1]
  if (keyMode && event.livemode !== (keyMode === 'live'))
    return NextResponse.json({error:'stripe_mode_mismatch'},{status:400})

  let receipt = null
  let productSession = event.data.object
  if (['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type) && settled(productSession)) {
    try { productSession = await validateSessionShipping(supabase, stripe, productSession)
      receipt = await stageDiscount(supabase,stripe,event.data.object)
    }
    catch (error) { console.error('[shipping] paid session requires reconciliation', { session:productSession.id, code:error.message }); return NextResponse.json({ error:'shipping_payment_requires_reconciliation' }, { status:500 }) }
  }
  const paidEvent = ['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)

  if (productSession.metadata?.fine_art_checkout) {
    if (!paidEvent || !settled(productSession))
      return NextResponse.json({ received:true })
    try {
      const purchase = await completeFineArtCheckout(supabase,stripe,event.data.object,productSession)
      await recordStripeCustomer(purchase.orderId,productSession)
      const {data:types,error:typesError}=await supabase.from('order_items')
        .select('commercial_kind,product_type_snapshot,catalog_configuration_snapshot,physical_edition_unit_id').eq('order_id',purchase.orderId)
      if(typesError)throw typesError
      if(types.some(item=>orderItemKind(item)==='OPEN_EDITION')) {
        await notifyPrintOrder(supabase,purchase.orderId,{lang:productSession.metadata.jbu_language,testMode:productSession.livemode===false})
      } else if (!purchase.existing && productSession.customer_details?.email) {
        await sendOrderConfirmationEmail(productSession.customer_details.email,{
          orderId:purchase.orderId,orderUrl:(process.env.NEXT_PUBLIC_SITE_URL || 'https://www.josuebeltranuresti.com') + '/orders/' + purchase.orderId,
          receipt,totalAmount:event.data.object.amount_total / 100,currency:productSession.currency.toUpperCase(),artworks:purchase.items,
        })
      }
      return NextResponse.json({ received:true })
    } catch (error) {
      console.error('[fine-art-commerce] paid session requires reconciliation', { session:productSession.id,code:error.message })
      return NextResponse.json({ error:'fine_art_payment_requires_reconciliation' }, { status:500 })
    }
  }

  // Guest Open Edition print purchase. This isolated path never issues original
  // ownership certificates or calls complete_order_originals().
  if (event.data.object?.metadata?.guest_open_prints === 'v1') {
    try {
      const result=await processGuestOpenPrintWebhook(event, stripe, productSession)
      invalidatePrintDetail()
      return NextResponse.json(result)
    } catch (error) {
      console.error('[guest-prints] paid session needs reconciliation', {
        session: event.data.object?.id, reason: error?.message,
      })
      const checkoutId = event.data.object?.metadata?.guest_checkout_id
      if (/^[0-9a-f-]{36}$/i.test(checkoutId || '')) {
        try {
          await supabase.from('guest_open_print_checkouts').update({
            fulfillment_last_error: String(error?.message || 'fulfillment_failed').slice(0, 1000),
            fulfillment_failed_at: new Date().toISOString(),
          }).eq('id', checkoutId)
        } catch { /* Stripe will retry even if the reconciliation log is unavailable */ }
      }
      // Never acknowledge a paid-but-unrecorded order as fulfilled.
      return NextResponse.json({ error: 'guest_print_fulfillment_requires_reconciliation' }, { status: 500 })
    }
  }

  // Numbered physical edition: dedicated transactional unit path.
  // Must not call complete_order_originals() or artwork-level SOLD provenance.
  if (
    (paidEvent || event.type === 'checkout.session.expired') &&
    event.data.object?.metadata?.physical_edition_checkout === 'v1'
  ) {
    const session = event.data.object
    const holdId = session.metadata.physical_edition_hold_id
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!isUuid.test(holdId || '')) {
      console.error('[physical-edition] invalid hold metadata', { session: session.id })
      return NextResponse.json({ error: 'edition_invalid_hold' }, { status: 400 })
    }
    if (event.type === 'checkout.session.expired') {
      try {
        const { data: hold, error } = await supabase.from('physical_edition_checkout_holds')
          .select(physicalCheckoutSelect).eq('id', holdId).single()
        if (error || !hold || hold.stripe_session_id !== session.id) throw new Error('edition_session_mismatch')
        // Retrieve current Stripe payment state: an old expiration delivery must
        // never release a completed or potentially paid unit.
        const purchase = await reconcilePhysicalHold({ db: supabase, stripe,
          buyer: hold.buyer_user_id, hold, bindShipping: bindCheckoutShipping })
        if (['unresolved', 'processing', 'open', 'preparing'].includes(purchase.state)) throw new Error('edition_expiration_unresolved')
        return NextResponse.json({ received: true, expired: purchase.canStartNew })
      } catch (error) {
        console.error('[physical-edition] expiry requires reconciliation', { session: session.id, code: error.message })
        return NextResponse.json({ error: 'edition_expiration_failed' }, { status: 500 })
      }
    }
    if (!settled(session)) {
      return NextResponse.json({ received: true, unpaid: true })
    }
    try {
      const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 2 })
      if (lineItems.has_more || lineItems.data.length !== 1 || lineItems.data[0].quantity !== 1) {
        throw new Error('edition_line_items_invalid')
      }
      const gross = catalogAmounts(productSession,lineItems.data)
      const paid = mxnFulfillment({...productSession,amount_total:gross.total},gross.lines)
      if (paid.units.length !== 1 || paid.total <= 0 ||
          Math.abs(paid.units[0] - paid.total) > 0.01) {
        throw new Error('edition_payment_amount_invalid')
      }
      const shipping = session.collected_information?.shipping_details?.address ||
        session.shipping_details?.address || session.customer_details?.address || {}
      const { data: sale, error } = await supabase.rpc('fulfill_physical_edition_checkout', {
        _hold: holdId,
        _session: session.id,
        _intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null,
        _email: session.customer_details?.email || session.customer_email,
        _name: session.customer_details?.name || null,
        _phone: session.customer_details?.phone || null,
        _shipping: shipping,
        _amount: paid.total,
      })
      if (error || !sale?.order_id) throw new Error(error?.message || 'edition_fulfillment_failed')
      await recordCharged(sale.order_id, session, paid.charge)
      if (!sale.existing) {
        // Do not generate or claim the old artwork-level certificate here.
        if (session.customer_details?.email || session.customer_email) {
          await sendOrderConfirmationEmail(session.customer_details?.email || session.customer_email, {
            orderId: sale.order_id,
            orderUrl: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://www.josuebeltranuresti.com'}/orders/${sale.order_id}`,
            receipt,totalAmount: Number(session.amount_total) / 100,
            currency: paid.charge.currency.toUpperCase(),
            artworks: [{ title: lineItems.data[0].description || 'Physical edition', sku: sale.unit_identifier }],
          })
        }
      }
      return NextResponse.json({ received: true, edition: true, duplicate: Boolean(sale.existing) })
    } catch (error) {
      // Never acknowledge unfulfilled paid sessions. Stripe retries; reconcile
      // with authoritative Stripe session before manual refund/release.
      console.error('[physical-edition] paid session requires reconciliation', { session: session.id, code: error.message })
      return NextResponse.json({ error: 'paid_edition_requires_reconciliation' }, { status: 500 })
    }
  }

  // Same existing order contract for accepted offers and auction winners.
  if(paidEvent){
    const session=event.data.object,m=session.metadata||{}
    if(m.pending_contract==='v1'&&(m.offer_id||(m.auction_id&&m.auction_sale_type==='BID'))){
      if(session.mode!=='payment'||session.payment_status!=='paid')return NextResponse.json({received:true,unpaid:true})
      const shipping=session.collected_information?.shipping_details?.address||session.shipping_details?.address||session.customer_details?.address||{}
      let pendingAmount
      try{pendingAmount=pendingMxnAmount(productSession)}catch(e){console.error('[payments] paid session requires reconciliation',{session:session.id,code:e.message});return NextResponse.json({error:'Paid purchase requires reconciliation'},{status:500})}
      const {data:sale,error}=await supabase.rpc('finalize_pending_purchase',{_source:m.offer_id?'OFFER':'AUCTION',_id:m.offer_id||m.auction_id,_user:m.user_id,_session:session.id,_intent:session.payment_intent,_amount:pendingAmount.amount,_currency:'mxn',_paid_at:new Date(event.created*1000).toISOString(),_name:session.customer_details?.name||null,_phone:session.customer_details?.phone||null,_shipping:shipping})
      if(error||!sale?.order_id){console.error('[payments] fulfillment requires reconciliation',{session:session.id,error});return NextResponse.json({error:'Paid purchase requires reconciliation'},{status:500})}
      await recordArtworkSold({artworkId:sale.artwork_id,orderId:sale.order_id,auction:m.auction_id?{id:m.auction_id,saleType:'BID'}:null},supabase)
      await recordCharged(sale.order_id,session,pendingAmount.charge)
      if(!sale.existing&&sale.email)await sendOrderConfirmationEmail(sale.email,{orderId:sale.order_id,orderUrl:`${process.env.NEXT_PUBLIC_SITE_URL||'https://www.josuebeltranuresti.com'}/orders/${sale.order_id}`,receipt,totalAmount:Number(session.amount_total)/100,currency:pendingAmount.charge.currency.toUpperCase(),artworks:[{title:sale.title,sku:sale.sku}]})
      return NextResponse.json({received:true,duplicate:!!sale.existing})
    }
  }

  if (!paidEvent) return NextResponse.json({received:true})
  const session=event.data.object
  if(!settled(session))return NextResponse.json({received:true,unpaid:true})
  try {
    const metadata=session.metadata||{}
    const printCart = metadata.print_cart === 'v1'
    const legacyItems = metadata.purchased_items ? JSON.parse(metadata.purchased_items) :
      metadata.purchased_ids ? JSON.parse(metadata.purchased_ids).map(id => ({ id, type: 'ORIGINAL' })) :
        metadata.artwork_id ? [{ id: metadata.artwork_id, type: metadata.item_type || 'ORIGINAL' }] : []
    const existing=await supabase.from('orders').select('id').eq('stripe_session_id',session.id).maybeSingle()
    if(existing.error)throw new Error('order_lookup_failed')
    const lines = await stripe.checkout.sessions.listLineItems(session.id, {
      limit: 100, ...(printCart ? { expand: ['data.price.product'] } : {}),
    })
    const items = printCart ? lines.data.map(printCheckoutItem) : legacyItems
    if (!Array.isArray(items) || !items.length || items.length > 30) throw new Error('invalid_items')
    if (lines.has_more || lines.data.length !== items.length) throw new Error('line_items_mismatch')
    const gross = catalogAmounts(productSession,lines.data)
    const mxn=mxnFulfillment({...productSession,amount_total:gross.total},gross.lines)
    const fulfillmentItems=items.map((item,index)=>({id:typeof item==='string'?item:item.id||item.artwork_id||item._id,type:typeof item==='string'?'ORIGINAL':item.type||item.item_type||'ORIGINAL',quantity:lines.data[index].quantity,unit_amount:mxn.units[index]}))
    if (printCart) {
      fulfillmentItems.forEach((item, index) => {
        if (item.type === 'PRINT') Object.assign(item, items[index])
      })
    } else {
      await resolveLegacyPrintSnapshots(supabase, items, fulfillmentItems)
    }
    const shipping=session.collected_information?.shipping_details?.address||session.shipping_details?.address||session.customer_details?.address||{}
    const result=await supabase.rpc('fulfill_stripe_order',{_session:session.id,_intent:typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||null,_email:session.customer_details?.email||session.customer_email,_name:session.customer_details?.name||null,_phone:session.customer_details?.phone||null,_shipping:shipping,_amount:mxn.total,_items:fulfillmentItems,_auction:metadata.auction_id||null,_user:/^[0-9a-f-]{36}$/i.test(metadata.user_id||'')?metadata.user_id:null,_sale_type:metadata.auction_sale_type==='BUY_NOW'?'BUY_NOW':'BID',_auction_amount:metadata.auction_amount?Number(metadata.auction_amount):null,_promo:metadata.welcome_promo_id||null})
    if(result.error||!result.data)throw new Error(result.error?.message||'fulfillment_failed')
    if (fulfillmentItems.some(item=>item.type==='PRINT')) invalidatePrintDetail()
    await recordCharged(result.data,session,mxn.charge)
    if (fulfillmentItems.some(item => item.revision_id)) await Promise.allSettled([deliverNotificationEmails(supabase, result.data)])
    for(const item of fulfillmentItems)if(item.type!=='PRINT')await recordArtworkSold({artworkId:item.id,orderId:result.data,auction:metadata.auction_id?{id:metadata.auction_id,saleType:metadata.auction_sale_type}:null},supabase)
    await recordStripeCustomer(result.data,session)
    const {data:paidItems,error:paidItemsError}=await supabase.from('order_items')
      .select('commercial_kind,product_type_snapshot,catalog_configuration_snapshot,physical_edition_unit_id').eq('order_id',result.data)
    if(paidItemsError)throw paidItemsError
    if(paidItems.some(item=>orderItemKind(item)==='OPEN_EDITION')) {
      await notifyPrintOrder(supabase,result.data,{lang:session.locale,testMode:session.livemode===false})
    } else if(!existing.data&&session.customer_details?.email)
      await sendOrderConfirmationEmail(session.customer_details.email,{orderId:result.data,orderUrl:`${process.env.NEXT_PUBLIC_SITE_URL||'https://www.josuebeltranuresti.com'}/orders/${result.data}`,receipt,totalAmount:session.amount_total/100,currency:mxn.charge.currency.toUpperCase(),artworks:lines.data.map(line=>({title:line.description||'Artwork',sku:''}))})
    await supabase.from('stripe_events').upsert({id:event.id,type:event.type},{onConflict:'id'})
    return NextResponse.json({received:true})
  } catch(error) {
    // Never acknowledge a paid inventory conflict as fulfilled. Stripe retries; operator reconciles/refunds.
    console.error('[payments] paid session requires reconciliation',{session:session.id,code:error.message})
    return NextResponse.json({error:'Paid purchase requires reconciliation'},{status:500})
  }
}
