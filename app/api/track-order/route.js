import {createHash} from 'node:crypto'
import {serviceClient} from '@/lib/offersAuth'
import {readOrderTracking,normalizeBuyerEmail} from '@/lib/orderTracking.server'
import {trackingDigest,verifyTrackingToken} from '@/lib/orderTrackingAccess.server'
import {isCommerceId} from '@/lib/productCatalog/commerce'
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}
const response=(data,status=200)=>Response.json(data,{status,headers})

export async function POST(request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json'))return response({error:'not_found'},404)
    const raw=await request.text()
    if (raw.length>2048) return response({error:'not_found'},404)
    const input=JSON.parse(raw)
    if (!input || typeof input!=='object')return response({error:'not_found'},404)
    const db=serviceClient()
    const access=verifyTrackingToken(input?.token)
    let id=access?.id
    if (access?.scope==='checkout') {
      const {data,error}=await db.from('fine_art_checkouts').select('order_id').eq('id',id).maybeSingle()
      if (error) throw error
      if (!data) return response({error:'not_found'},404)
      if (!data.order_id) return response({status:'pending'},202)
      id=data.order_id
    } else if (!access && /^[a-f0-9]{64}$/.test(input?.token || '')) {
      const hash=createHash('sha256').update(input.token).digest('hex')
      const {data,error}=await db.from('guest_open_print_checkouts').select('order_id').eq('token_hash',hash).maybeSingle()
      if (error) throw error
      id=data?.order_id
    }
    const email=normalizeBuyerEmail(input?.email)
    const byEmail=!input?.token
    if (byEmail) {
      const address=request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
      const {data:allowed,error}=await db.rpc('consume_order_tracking_attempt',{_bucket:trackingDigest('track-ip:'+address)})
      if (error) throw error
      if (!allowed) return response({error:'rate_limited'},429)
      const number=String(input.number || '').trim().replace(/^#/,'')
      if (!email || email.length>254 || !email.includes('@'))return response({error:'not_found'},404)
      if (/^[a-f0-9]{8}$/i.test(number)) {
        const {data,error:lookupError}=await db.rpc('find_order_tracking_reference',{_reference:number,_email:email})
        if (lookupError)throw lookupError
        id=data
      } else if (isCommerceId(number)) {
        const {data:owner,error:ownerError}=await db.from('orders').select('buyer_email').eq('id',number).maybeSingle()
        if (ownerError)throw ownerError
        if (owner && normalizeBuyerEmail(owner.buyer_email)===email)id=number
      }
    }
    if (!id) return response({error:'not_found'},404)
    const result=await readOrderTracking(db,id)
    if (!result || result.view.payment!=='PAID' ||
        (byEmail && normalizeBuyerEmail(result.email)!==email)) return response({error:'not_found'},404)
    return response({status:'paid',order:result.view})
  } catch {
    return response({error:'unavailable'},503)
  }
}
