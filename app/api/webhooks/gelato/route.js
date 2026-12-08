import { timingSafeEqual } from 'node:crypto'
import {serviceClient} from '@/lib/offersAuth'
import {fulfillmentService} from '@/lib/productCatalog/fulfillment'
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
    const {data:job,error}=await db.from('catalog_fulfillment_jobs').select('id')
      .eq('provider_code','gelato').eq('provider_order_id',event.orderId).eq('state','submitted').maybeSingle()
    if(error)throw error
    // Provider callbacks only trigger a read of the already bound order. Their
    // body is never used to write a status, a tracking URL, or customer data.
    let jobId=job?.id
    if(!jobId && /^[a-f0-9-]{36}$/i.test(event.orderReferenceId || '')) {
      const {data,error:referenceError}=await db.from('catalog_fulfillment_jobs').select('id')
        .eq('provider_code','gelato').eq('id',event.orderReferenceId).eq('state','submitted').maybeSingle()
      if(referenceError)throw referenceError
      jobId=data?.id
    }
    if(jobId)await fulfillmentService(db,null,providerAdapter).syncFulfillment({jobId})
    return Response.json({received:true})
  } catch {
    return Response.json({error:'tracking_sync_failed'},{status:503})
  }
}
