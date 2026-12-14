import { timingSafeEqual } from 'node:crypto'
import {serviceClient} from '@/lib/offersAuth'
import {syncGelatoGroup} from '@/lib/productCatalog/gelatoGroup'
import {providerAdapter} from '@/lib/productCatalog/providers'

export async function POST(request) {
  const secret=process.env.GELATO_TRACKING_WEBHOOK_SECRET
  const supplied=new URL(request.url).searchParams.get('key') || ''
  if (!secret || secret.length<32 || Buffer.byteLength(supplied)!==Buffer.byteLength(secret) ||
      !timingSafeEqual(Buffer.from(supplied),Buffer.from(secret)))
    return Response.json({error:'not_found'},{status:404})
  try {
    const raw=await request.text()
    if (raw.length>65536)return Response.json({error:'invalid_event'},{status:400})
    const event=JSON.parse(raw)
    if(event.event!=='order_status_updated')return Response.json({received:true})
    if(typeof event.orderId!=='string' || !/^[a-f0-9-]{36}$/i.test(event.orderId))
      return Response.json({error:'invalid_event'},{status:400})
    const db=serviceClient()
    // The event is only a hint. Read the bound order with server credentials.
    const byReference=/^[a-f0-9-]{36}$/i.test(event.orderReferenceId || '')
    const {data:group,error}=await db.from('gelato_groups').select('order_id,provider_order_id,state')
      .eq(byReference?'order_id':'provider_order_id',byReference?event.orderReferenceId:event.orderId).maybeSingle()
    if(error)throw error
    if(group?.provider_order_id){
      const provider=providerAdapter('gelato')
      const remote=await provider.getOrder(group.provider_order_id)
      if(remote.id===group.provider_order_id && remote.orderReferenceId===group.order_id && remote.orderType==='order'){
        const result=await db.from('gelato_groups').update({state:'submitted'}).eq('order_id',group.order_id).select('order_id').single()
        if(result.error)throw result.error
        await syncGelatoGroup(db,provider,group.order_id,group.provider_order_id)
      }
    }
    return Response.json({received:true})
  } catch {
    return Response.json({error:'tracking_sync_failed'},{status:503})
  }
}
