import { settled } from '@/lib/stripeDiscount'
import Stripe from 'stripe'
import { createHash, timingSafeEqual } from 'node:crypto'
import { serviceClient } from '@/lib/offersAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
export async function GET(request) {
  if (process.env.ENABLE_GUEST_OPEN_EDITION_CHECKOUT !== 'true')
    return Response.json({ status: 'unavailable' }, { status: 503, headers: noStore })
  const sessionId = new URL(request.url).searchParams.get('session_id')
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId || ''))
    return Response.json({ status: 'invalid' }, { status: 400, headers: noStore })
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    if (session.metadata?.guest_open_prints !== 'v1' ||
      !settled(session))
      return Response.json({ status: 'pending' }, { headers: noStore })
    const db = serviceClient()
    const { data, error } = await db.from('guest_open_print_checkouts').select('order_id,token_hash,email_state')
      .eq('id', session.metadata.guest_checkout_id).eq('stripe_session_id', session.id).maybeSingle()
    if (error) throw error
    if (!data?.order_id) return Response.json({ status: 'processing' }, { headers: noStore })
    const receipt = {
      status: 'paid',
      // Public proof-of-purchase reference only; no customer PII or access token.
      order_reference: data.order_id.slice(0, 8).toUpperCase(),
      confirmation_email_status: data.email_state === 'SENT' ? 'sent' : 'not_sent',
    }
    // Stripe session IDs are NOT proof of buyer identity. Only the initiating
    // browser's independent, 256-bit access token may reveal the private order URL.
    const token = request.headers.get('x-jbu-guest-token') || ''
    if (/^[a-f0-9]{64}$/.test(token) && /^[a-f0-9]{64}$/.test(data.token_hash || '')) {
      const digest = createHash('sha256').update(token).digest()
      const stored = Buffer.from(data.token_hash, 'hex')
      if (stored.length === digest.length && timingSafeEqual(stored, digest))
        return Response.json({ ...receipt, order_url: '/track-order#access=' + token }, { headers: noStore })
    }
    return Response.json(receipt, { headers: noStore })
  } catch (error) {
    console.error('[guest-prints] status query failed', { reason: error?.message })
    return Response.json({ status: 'unavailable' }, { status: 503, headers: noStore })
  }
}
