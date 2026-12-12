import 'server-only'
import {certificateEligible,fulfillmentStage,orderItemKind,orderPrintDetails} from './orderPresentation.js'
import {publicPrintImageUrl} from './printImages.js'

export const orderTrackingSite=()=> (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.josuebeltranuresti.com').replace(/\/+$/,'')
export const secureTrackingUrl=(token,lang)=>orderTrackingSite()+'/track-order'+(lang==='en'?'?lang=en':'')+'#access='+token
const safeUrl=value=>typeof value==='string' && /^https:\/\//i.test(value) ? value : null
export const normalizeBuyerEmail=value=>typeof value==='string' ? value.trim().toLowerCase() : ''

export async function readOrderTracking(db,id) {
  const [order,items,jobs]=await Promise.all([
    db.from('orders').select('id,created_at,status,payment_status,production_status,shipping_status,charged_currency,charged_amount,stripe_subtotal,stripe_discount,stripe_promotion_code,total_amount_mxn,fx_usd_per_mxn,courier_name,tracking_number,tracking_url,buyer_email,shipping_amount,shipping_currency').eq('id',id).maybeSingle(),
    db.from('order_items').select('id,title_snapshot,quantity,unit_price_mxn,sku_snapshot,commercial_kind,product_type_snapshot,claim_token_snapshot,physical_edition_unit_id,print_variant_id,print_size_snapshot,print_finish_snapshot,print_framing_snapshot,print_options_snapshot,print_image_url_snapshot,catalog_configuration_snapshot').eq('order_id',id),
    db.from('catalog_fulfillment_jobs').select('id,order_item_id,state,provider_status,public_shipments').eq('order_id',id),
  ])
  if (order.error || items.error || jobs.error) throw new Error('order_tracking_unavailable')
  if (!order.data) return null
  const row=order.data
  const currency=row.charged_currency || 'MXN'
  const shipments=jobs.data.flatMap(job=>(job.public_shipments || []).map(shipment=>({
    itemId:job.order_item_id,carrier:shipment.carrier || null,number:shipment.number || null,url:safeUrl(shipment.url),
    estimate:shipment.estimate || null,
  })))
  if (row.tracking_number && !shipments.some(shipment=>shipment.number===row.tracking_number))
    shipments.push({carrier:row.courier_name,number:row.tracking_number,url:safeUrl(row.tracking_url)})
  return {email:row.buyer_email, view:{
    id:row.id,date:row.created_at,status:row.status,payment:row.payment_status,shipping:row.shipping_status,
    production:row.production_status,currency,total:Number(row.charged_amount ?? row.total_amount_mxn),
    ...(row.stripe_discount>0 ? {subtotal:Number(row.stripe_subtotal),discount:Number(row.stripe_discount),code:row.stripe_promotion_code} : {}),
    shippingMinor:row.shipping_currency===currency && row.shipping_amount!=null ? Math.round(row.shipping_amount*100) : null,
    items:items.data.map(item=>({
      id:item.id,artworkId:item.catalog_configuration_snapshot?.artworkId || null,variantId:item.catalog_configuration_snapshot?.variantId || null,kind:orderItemKind(item),title:item.title_snapshot,version:item.catalog_configuration_snapshot?.artworkTitle || null,
      certificateEligible:certificateEligible(item),details:orderPrintDetails(item),image:publicPrintImageUrl(item.print_image_url_snapshot,orderTrackingSite()),
      quantity:item.quantity,price:item.catalog_configuration_snapshot?.amountMinor!=null
        ? item.catalog_configuration_snapshot.amountMinor/100
        : Number((Number(item.unit_price_mxn)*(currency==='USD' ? Number(row.fx_usd_per_mxn || 0) : 1)).toFixed(2)),
      stages:jobs.data.filter(job=>job.order_item_id===item.id).map(job=>fulfillmentStage(
        job.state==='reconciliation_required' ? job.state : job.provider_status || job.state)),

    })),shipments,
  }}
}
