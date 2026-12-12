// Only called with a signed event or a server-retrieved Checkout Session.
export function settled(session) {
  return session?.mode === 'payment' && (session.payment_status === 'paid' ||
    (session.payment_status === 'no_payment_required' && session.status === 'complete' &&
      session.amount_total === 0 && session.amount_subtotal > 0 &&
      session.total_details?.amount_discount === session.amount_subtotal))
}

// JBU's inventory RPCs validate list prices. Reconcile every net line before
// projecting gross prices for those RPCs. Shipping is validated separately.
export function catalogAmounts(session, lines) {
  const discount = session.total_details?.amount_discount ?? 0
  if (discount === 0) return { lines, total:session.amount_total }
  const cents = n => Number.isSafeInteger(n) && n >= 0
  let gross = 0, net = 0
  for (const line of lines) {
    if (line.currency !== session.currency || !cents(line.amount_total) ||
        !cents(line.amount_subtotal) || !cents(line.amount_discount) ||
        line.amount_subtotal - line.amount_discount !== line.amount_total)
      throw new Error('stripe_discount_line_mismatch')
    gross += line.amount_subtotal
    net += line.amount_total
  }
  if (!cents(discount) || gross !== session.amount_subtotal ||
      net !== session.amount_total || gross - net !== discount)
    throw new Error('stripe_discount_mismatch')
  return { lines:lines.map(line=>({...line,amount_total:line.amount_subtotal})), total:gross }
}

export async function stageDiscount(db,stripe,session) {
  const discount = session.total_details?.amount_discount ?? 0
  if (!discount) return null
  const shipping = session.total_details.amount_shipping ?? 0
  if (!Number.isSafeInteger(discount) || discount < 0 || discount > session.amount_subtotal ||
      session.amount_subtotal - discount + shipping !== session.amount_total)
    throw new Error('stripe_discount_mismatch')
  let promo = session.discounts?.[0]?.promotion_code
  if (!promo && !session.metadata?.welcome_promo_id) {
    const expanded = await stripe.checkout.sessions.retrieve(session.id,{expand:['total_details.breakdown']})
    promo = expanded.total_details?.breakdown?.discounts?.[0]?.discount?.promotion_code
  }
  const code = typeof promo === 'string' ? (await stripe.promotionCodes.retrieve(promo)).code : promo?.code
  const row = {
    session_id:session.id, currency:session.currency.toUpperCase(),
    subtotal:session.amount_subtotal, discount, total:session.amount_total,
    shipping, code:code || null, fx:session.currency==='usd' ? Number(session.metadata.fx_usd_per_mxn) : 1,
  }
  const {error} = await db.from('stripe_discount_receipts').upsert(row,{onConflict:'session_id',ignoreDuplicates:true})
  if (error) throw error
  return row
}
