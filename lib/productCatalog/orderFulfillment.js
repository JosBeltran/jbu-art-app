import {orderPrintDetails} from '../orderPresentation.js'
import {checked} from './service.js'

export function lineProvider(line){
  return line.job?.provider_code || line.mappings[0]?.provider || line.suppliers[0]?.provider || ''
}

export async function orderFulfillment(db, orderId) {
  const [order, items, jobs] = await Promise.all([
    checked(db.from('orders').select('stripe_session_id,shipping_address,charged_currency,stripe_subtotal,stripe_discount').eq('id',orderId).single()),
    checked(db.from('order_items').select('id,title_snapshot,sku_snapshot,quantity,print_variant_id,print_asset_revision_id,print_size_snapshot,print_finish_snapshot,print_framing_snapshot,print_options_snapshot,catalog_configuration_snapshot').eq('order_id',orderId)),
    checked(db.from('catalog_fulfillment_jobs').select('id,masterRevision:snapshot->>revisionId,mapping_id,order_item_id,provider_code,state,provider_status,provider_order_id,shipping_method,gelato_create_attempted_at,public_shipments,approved_quote:provider_quotes(currency,manufacturing_minor,tax_minor,options,expires_at)').eq('order_id',orderId)),
  ])
  const printItems = items.filter(item => item.catalog_configuration_snapshot?.variantId || item.print_variant_id)
  const variantIds = printItems.flatMap(item => item.catalog_configuration_snapshot?.variantId || [])
  const legacyIds = printItems.flatMap(item => !item.catalog_configuration_snapshot && item.print_variant_id ? [item.print_variant_id] : [])
  const priceEntryIds=printItems.flatMap(item=>item.catalog_configuration_snapshot?.priceEntryId || [])
  const selection='id,artwork_print_id,legacy_print_id,provider_product_mappings(id,provider_code,external_variant_id,external_configuration,enabled,validation_status,allowed_countries,production_asset_id)'
  const [variants,legacy,priceEntries] = await Promise.all([
    variantIds.length ? checked(db.from('product_variants').select(selection).in('id',variantIds)) : [],
    legacyIds.length ? checked(db.from('product_variants').select(selection).in('legacy_print_id',legacyIds)) : [],
    priceEntryIds.length ? checked(db.from('price_book_entries').select('id,provider_quotes(currency,manufacturing_minor,shipping_minor,tax_minor)').in('id',priceEntryIds)) : [],
  ])
  const jobByItem=new Map(jobs.map(job=>[job.order_item_id,job]))
  const byVariant=new Map(variants.map(row=>[row.id,row]))
  const byLegacy=new Map(legacy.map(row=>[row.legacy_print_id,row]))
  const byPrice=new Map(priceEntries.map(row=>[row.id,row.provider_quotes]))
  const country=order.shipping_address?.country
  const lines=printItems.map(item=>{
    const sale=item.catalog_configuration_snapshot
    const variant=sale ? byVariant.get(sale.variantId) : byLegacy.get(item.print_variant_id)
    const job=jobByItem.get(item.id)
    const suppliers=sale?.supplierConfiguration || []
    const mappings=(variant?.provider_product_mappings || []).filter(mapping=>
      (!job || job.provider_code===mapping.provider_code) &&
      (!sale || suppliers.some(supplier=>supplier.provider===mapping.provider_code && supplier.variant===mapping.external_variant_id &&
        canonicalJson(supplier.configuration)===canonicalJson(mapping.external_configuration))))
    return {family:sale?.commercialFamily || sale?.productFamily,masterRevision:job?.masterRevision,id:item.id,title:item.title_snapshot,sku:sale?.sku || item.sku_snapshot,version:sale?.artworkTitle,
      details:orderPrintDetails(item),quantity:item.quantity,artworkId:sale?.artworkId,printId:variant?.artwork_print_id,
      legacy:!sale,suppliers,job,amountMinor:sale?.amountMinor,currency:sale?.currency,
      historical:byPrice.get(sale?.priceEntryId),
      mappings:mappings.map(mapping=>({id:mapping.id,provider:mapping.provider_code,uid:mapping.external_variant_id,configuration:mapping.external_configuration,
        linkedMaster:Boolean(mapping.production_asset_id), eligible:Boolean(country && mapping.enabled && mapping.validation_status==='validated' &&
          (!mapping.allowed_countries?.length || mapping.allowed_countries.includes(country)))})),
    }
  })
  const gelato=lines.filter(row=>lineProvider(row)==='gelato')
  const gross=gelato.every(row=>row.currency===order.charged_currency && Number.isSafeInteger(row.amountMinor))
    ? gelato.reduce((sum,row)=>sum+row.amountMinor*row.quantity,0) : null
  const subtotal=Math.round(Number(order.stripe_subtotal)*100)
  const discount=Math.round(Number(order.stripe_discount)*100)
  const paidMinor=gross==null || (discount && subtotal<gross) ? null :
    gross-(discount && subtotal ? Math.round(discount*gross/subtotal) : 0)
  return {lines,country,paidMinor,allocated:Boolean(discount && subtotal>gross),currency:order.charged_currency,test:!order.stripe_session_id?.startsWith('cs_live_')}
}

function canonicalJson(value) {
  if (Array.isArray(value)) return '['+value.map(canonicalJson).join(',')+']'
  if (value && typeof value==='object') return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonicalJson(value[key])).join(',')+'}'
  return JSON.stringify(value)
}
