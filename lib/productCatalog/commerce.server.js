import {createHash} from 'node:crypto'
import {physicalView} from './physicalView.js'
import {commercialFamily,selectionCatalog} from './wallArtIdentity.js'
import {frameProfileFromSku} from './customerPrintConfiguration.js'
import 'server-only'
import { checked } from './service.js'
import { fineArtCurrencies, marketVariant } from './commerce.js'
import { effectiveItemCountries } from '../shippingCountries.js'
import {printBorder,printBorderLabel,variantPresentationBorder} from '../printPresentation.js'

const attributeValues = rows => rows.map(row => ({
  code: row.attribute_code,
  value: row.text_value ?? row.number_value ?? row.boolean_value ?? row.enum_value,
}))
const size = attrs => attrs.find(row => row.code === 'size')?.value || ''

function verifiedGallery(row) {
  const primary = row.product_variant_assets.find(link=>link.is_primary)
  const configuration = JSON.stringify(primary?.configuration_snapshot)
  return row.product_variant_assets.filter(link => link.verified_at && JSON.stringify(link.configuration_snapshot) === configuration && link.art_assets?.visibility === 'public' &&
    link.art_assets.processing_status === 'ready' && ['mockup','lifestyle'].includes(link.art_assets.asset_type) && link.art_assets.public_url)
    .sort((a,b) => Number(b.is_primary) - Number(a.is_primary) || a.display_order - b.display_order)
    .map(link => ({ url:link.art_assets.public_url, altEs:link.alt_es, altEn:link.alt_en, primary:link.is_primary }))
}

// Only the direct purchase path needs the original specification and edition guard.
const purchaseFields = 'artwork_print_id,source_print:artwork_prints!product_variants_artwork_print_id_fkey(id,artwork_id,is_active,border_unit,border_value,edition_type),'

export async function loadFineArtVariants(db, shipping, { artworkIds = null, variantIds = null, listing = false, deferPriceValidity = false, maxVariants = Infinity, onPartialError } = {}) {
  const lookup = listing ? 'public_listed_fine_art_variant_ids' : variantIds?.length ? 'curation_purchase_ids' : 'public_fine_art_variant_ids'
  const skipFailedBatch = error => {
    if (!onPartialError) throw error
    onPartialError(error)
    return []
  }
  const ids = []
  for (let offset = 0; ; offset += 200) {
    const count=Math.min(200,maxVariants-offset)
    if (count<=0) break
    const page = await checked(db.rpc(lookup, { _artworks: artworkIds, _variants: variantIds }).range(offset,offset+count-1))
      .catch(skipFailedBatch)
    ids.push(...(page || []))
    if (!page || page.length < count) break
  }
  if (!ids?.length) return []
  const output = []
  const offers=new Map(ids.filter(row=>row.offers?.length).map(row=>[row.id,row.offers]))
  for (let offset = 0; offset < ids.length; offset += 80) {
    output.push(...await hydrateFineArtVariants(db, shipping, ids.slice(offset,offset + 80).map(row => row.id),
      {deferPriceValidity,onPartialError,purchase:!listing,offers}))
  }
  return output
}

export async function hydrateFineArtVariants(db, shipping, ids, {deferPriceValidity=false,onPartialError,compact=false,purchase=false,includePrices=!compact,offers=new Map(),onExcluded}={}) {
  const output = []
  if (!ids?.length) return []
  const selectFields = `
    id,sku,status,${compact ? '' : 'title,replaces_print_id,'}allowed_countries,
    ${purchase ? purchaseFields : ''}
    wall_art_mockups(width_mm,height_mm,border_mm,fit${compact ? '' : ',scenes'}),
    products!inner(id,family_code,title_es,title_en,${compact ? '' : 'description_es,description_en,'}status,
      artwork_products!inner(is_primary,artworks!inner(id,sku,title,title_en,series,allowed_shipping_countries${compact ? ',series_id,primary_image_url,version_parent_id,is_historical_version' : ',shipping_policy_ids'}))),
    product_discovery_selections(product_discovery_candidates(provider_code,external_variant_id,catalog_id:catalog_snapshot->>catalogId)),
    provider_product_mappings(${compact ? 'provider_code,external_variant_id' : 'id,provider_code,external_variant_id,external_configuration'}),
    product_variant_attribute_values(attribute_code,text_value,number_value,boolean_value,enum_value),
    product_variant_assets(is_primary,display_order,source,alt_es,alt_en,verified_at,configuration_snapshot,art_assets(visibility,processing_status,asset_type,public_url))${
      !includePrices ? '' : `,
    price_book_entries(id,product_variant_id,price_book_id,amount_minor,status,valid_from,valid_to,
      price_books(id,country,currency,channel,segment,priority,status,valid_from,valid_to))`
    }
  `
  const query = db.from('product_variants').select(selectFields)
    .in('id', ids)
    .eq('products.artwork_products.is_primary',true).eq('product_variant_assets.role','gallery')
  if(offers.size)query.in('status',['active','ready']).in('products.status',['published','ready'])
  else query.eq('status','active').eq('products.status','published')
  if(includePrices)query.eq('price_book_entries.status','active')
  if(compact)query.eq('product_variant_assets.is_primary',true)
  const rows=await checked(query).catch(error=>{
      if(!onPartialError)throw error
      onPartialError(error)
      return []
    })
  const galleries = new Map(rows.map(row=>[row.id,verifiedGallery(row)]))
  const missing = rows.filter(row=>!galleries.get(row.id)[0]?.primary).map(row=>row.id)
  const studioMockups = new Map()
  if (missing.length) {
    const {data,error} = await db.rpc('fine_art_studio_default_mockups', { _variants:missing }).select('variant_id,source_url')
    if (!error) for (const mockup of data || []) studioMockups.set(mockup.variant_id,mockup.source_url)
    else if (onPartialError) onPartialError(error)
    else if (!['PGRST202','42883'].includes(error.code)) console.error('[prints] Studio mockup lookup failed:', error.code)
  }
  const now = Date.now()
  const current = row => (!row.valid_from || Date.parse(row.valid_from) <= now) && (!row.valid_to || Date.parse(row.valid_to) > now)
  for (const row of rows) {
    const product = row.products
    const art = product.artwork_products[0]?.artworks
    if (!art) {
      onExcluded?.(row, 'PRINT_NO_PUBLIC_PAGE')
      continue
    }
    const rates=offers.get(row.id) || []
    const generated=rates.some(rate=>rate.generated)
    if(offers.size && (generated ? row.status!=='ready' || !['ready','published'].includes(product.status)
      : row.status!=='active' || product.status!=='published'))continue
    const sourcePrint=purchase ? row.source_print : null
    if (purchase && row.artwork_print_id && sourcePrint?.is_active !== true &&
      !(generated && rates.some(rate=>rate.private_print) && sourcePrint?.edition_type==='OPEN' && sourcePrint.artwork_id===art.id && sourcePrint.id===row.artwork_print_id)) {
      onExcluded?.(row,'PRINT_INACTIVE_SPECIFICATION')
      continue
    }
    const attrs = attributeValues(row.product_variant_attribute_values)
    const borderAttr=attrs.find(attr=>attr.code==='jbu_border')
    const presentationBorder=purchase
      ? (sourcePrint && sourcePrint.id===row.artwork_print_id && sourcePrint.artwork_id===art.id ? printBorder(sourcePrint) : null)
      : variantPresentationBorder(borderAttr?.value)
    if(purchase && presentationBorder){
      if(borderAttr)borderAttr.value=printBorderLabel(sourcePrint)
      else attrs.push({code:'jbu_border',value:printBorderLabel(sourcePrint)})
    }
    if (!size(attrs) && row.wall_art_mockups?.width_mm && row.wall_art_mockups.height_mm) {
      attrs.push({ code:'size',value:`${row.wall_art_mockups.width_mm} × ${row.wall_art_mockups.height_mm} mm` })
    }
    const allowed=rates.length ? [...new Set([...(generated ? [] : row.allowed_countries || []),...rates.map(r=>r.country)])] : row.allowed_countries
    const countries = effectiveItemCountries({ allowed_shipping_countries:allowed, artwork:art }, shipping.globalCountries)
    const gallery = galleries.get(row.id)
    const primary = row.product_variant_assets.find(link=>link.is_primary)
    const studioMockup = studioMockups.get(row.id)
    if (!gallery[0]?.primary && studioMockup) {
      gallery.unshift({ url:studioMockup, altEs:art.title, altEn:art.title_en || art.title, primary:true, illustration:true })
    }
    if (!gallery[0]?.primary || !countries.length) {
      onExcluded?.(row, !gallery[0]?.primary ? 'PRINT_MISSING_IMAGE' : 'PRINT_MX_UNAVAILABLE')
      continue
    }
    const values=Object.fromEntries(attrs.map(({code,value})=>[code,value]))
    const mapping=row.provider_product_mappings?.find(m=>m.provider_code==='gelato')
    const catalog=selectionCatalog(row.product_discovery_selections,mapping)
    const family=values.commercial_family || commercialFamily(mapping?.provider_code,catalog,values,mapping?.external_variant_id,product.family_code)
    const frameProfile = frameProfileFromSku(values.frame_properties) || frameProfileFromSku(row.sku) || (row.provider_product_mappings || [])
      .filter(mapping=>mapping.provider_code==='gelato')
      .map(mapping=>frameProfileFromSku(mapping.external_variant_id)).find(Boolean)
    const books=generated ? [] : row.price_book_entries || []
    const privateEntries=rates.map(r=>({
      id:r.entry,product_variant_id:row.id,price_book_id:r.book,amount_minor:r.amount,status:'active',valid_to:r.expires_at,
      price_books:{id:r.book,country:r.country,currency:r.currency,priority:0,channel:'storefront',status:'active',valid_to:r.expires_at},
    }))
    const entries = !includePrices ? [] : books.concat(privateEntries).filter(e => e.status === 'active' && e.amount_minor <= 99999999 && (deferPriceValidity || current(e)) && e.price_books?.status === 'active' &&
      (deferPriceValidity || current(e.price_books)) && e.price_books.channel === 'storefront' && !e.price_books.segment && countries.includes(e.price_books.country) &&
      fineArtCurrencies.includes(e.price_books.currency))
    const variant = {
      ...(rates.length ? {onDemand:true} : {}),id:row.id, artworkPrintId:sourcePrint?.id || null, editionType:sourcePrint?.edition_type || null, productId:product.id, productFamily:product.family_code, commercialFamily:family, artworkId:art.id, artworkSku:art.sku, artworkTitle:art.title, artworkTitleEn:art.title_en,
      series:art.series, shippingPolicyIds:compact ? [] : (art.shipping_policy_ids || []), title:product.title_es, titleEn:product.title_en, description:compact ? null : product.description_es,
      descriptionEn:compact ? null : product.description_en, variantTitle:row.wall_art_mockups ? null : row.title, sku:row.sku,
      size:size(attrs), attributes:attrs, gallery, presentationBorder, frameProfile,
      previewGeometry:row.wall_art_mockups ? {visual:physicalView(family,values,frameProfile,mapping?.external_variant_id),exteriorWidthMm:Number(values.exterior_width_mm) || null,exteriorHeightMm:Number(values.exterior_height_mm) || null,widthMm:row.wall_art_mockups.width_mm,heightMm:row.wall_art_mockups.height_mm,borderMm:row.wall_art_mockups.border_mm, fit:row.wall_art_mockups.fit, scenes:row.wall_art_mockups.scenes} : null, countries, replacesPrintId:compact ? null : row.replaces_print_id,
      priceBooks:entries.map(e=>e.price_books), entries:entries.map(entry => ({ id:entry.id,product_variant_id:entry.product_variant_id,price_book_id:entry.price_book_id,
        amount_minor:entry.amount_minor,status:entry.status,valid_from:entry.valid_from,valid_to:entry.valid_to })),
      artworkShipping:art,
      supplierConfiguration:compact ? [] : (Array.isArray(primary?.configuration_snapshot?.providerMappings) ? primary.configuration_snapshot.providerMappings :
        studioMockup ? [...(row.provider_product_mappings || [])].sort((a,b)=>a.id.localeCompare(b.id)).map(mapping=>({
          provider:mapping.provider_code,variant:mapping.external_variant_id,configuration:mapping.external_configuration,
        })) : []),
    }
    // Opaque hint for already-loaded choices only. Never accepted as purchase authority.
    if(!compact && mapping && variant.previewGeometry && presentationBorder && variant.supplierConfiguration.length===1){
      const {widthMm,heightMm,fit}=variant.previewGeometry
      variant.styleKey=createHash('sha256').update(JSON.stringify([
        variant.productFamily,family,catalog,variant.supplierConfiguration,widthMm,heightMm,fit,presentationBorder,
        attrs.map(({code,value})=>[code,value]).sort(([a],[b])=>a.localeCompare(b)),
      ])).digest('base64url')
    }
    if (compact || (deferPriceValidity ? entries.length : countries.some(country => fineArtCurrencies.some(currency => marketVariant(variant,country,currency)))))
      output.push(variant)
    else onExcluded?.(row, countries.includes('MX') ? 'PRINT_NO_MXN_PRICE' : 'PRINT_MX_UNAVAILABLE')
  }
  return output
}

/** Public projection excludes supplier, production and internal shipping-policy data. */
export function fineArtPublic(variant) {
  return Object.fromEntries(Object.entries(variant).filter(([key]) => !['artworkShipping','sku','supplierConfiguration'].includes(key)))
}

export {catalogCartProjection} from './commerce.js'
