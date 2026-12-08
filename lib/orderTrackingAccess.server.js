import { createHmac,timingSafeEqual } from 'node:crypto'
import {isCommerceId} from './productCatalog/commerce.js'

const key=()=>process.env.ORDER_TRACKING_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
export function trackingDigest(value) {
  const secret=key()
  if (!secret) throw new Error('tracking_secret_missing')
  return createHmac('sha256',secret).update(value).digest('hex')
}
export function trackingToken(scope,id) {
  const expires=Math.floor(Date.now()/1000/86400)*86400+90*86400
  const value=scope+'.'+id+'.'+expires
  return value+'.'+trackingDigest('jbu-order-tracking:'+value)
}
export function verifyTrackingToken(token) {
  const [scope,id,expires,signature,...rest]=String(token || '').split('.')
  if (rest.length || !['order','checkout'].includes(scope) || !isCommerceId(id) ||
      !/^\d{10}$/.test(expires || '') || Number(expires)<=Date.now()/1000 ||
      !/^[a-f0-9]{64}$/.test(signature || '')) return null
  const expected=trackingDigest('jbu-order-tracking:'+scope+'.'+id+'.'+expires)
  return timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(signature,'hex')) ? {scope,id} : null
}
