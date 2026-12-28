import {reviewStudioRows} from './studioReview.js'
import {commercialFamily,physicalVariant} from './wallArtIdentity.js'
import {commercialAttributes} from './presentations.js'
import { providerNativeService } from './providerNative.server.js'
import { fingerprint } from './supplierCatalog.js'
import { supplierIndexService, indexedCandidate } from './supplierIndex.server.js'
import { studioCapabilities, studioGroup, studioCountryAllowed, describeStudioVariant, gelatoSeries } from './studioDiscovery.js'
import { HttpError } from '../certificates/adminAuth.server.js'
import { analyzeCompatibility, proposePrice, resolvePrice } from './pricing.js'
import { fulfillmentService } from './fulfillment.js'
import { providerAdapter } from './providers.js'
import { artworkGeometry, sourceMasterMatches, variantOrientation } from './configuration.js'
import { fineArtCurrencies } from './commerce.js'
import { isUnrelatedProduct,wallArtProductFamily } from './wallArt.js'
import {printBorderLabel} from '../printPresentation.js'
import {compatibleStudioPrints,searchStudioArtworks} from './studioPrints.js'
import {availablePrintMetadata,printImageMetadata} from '../printImageMetadata.server.js'

const shippingErrorCodes = new Set([
  'shipping_address_invalid','shipping_product_invalid','shipping_destination_unsupported',
  'shipping_methods_unavailable','shipping_provider_rejected','shipping_provider_transient','quote_requires_manual_review',
  'provider_not_configured',
])

export async function checked(query, missing = null) {
  const { data, error } = await query
  if (error) throw error
  if (missing && data == null) throw new HttpError(404, missing)
  return data
}

async function draftProduct(db, id) {
  const product = await checked(db.from('products').select('id,status,legacy_source,family_code').eq('id', id).maybeSingle(), 'product_missing')
  if (product.status !== 'draft' || product.legacy_source) throw new HttpError(409, 'product_reference_only')
  return product
}

async function candidateDetails(db, id) {
  const row=await checked(db.from('product_discovery_candidates')
    .select('*,provider_catalog_variants(external_sku,specification)').eq('id', id).maybeSingle(), 'candidate_missing')
  if(row.catalog_snapshot?.variant)row.provider_catalog_variants.specification=row.catalog_snapshot.variant
  return row
}

async function writableVariant(db, id, commercial = false) {
  const variant = await checked(db.from('product_variants').select('id,product_id,status').eq('id', id).maybeSingle(), 'variant_missing')
  if (commercial) {
    if (['active','archived'].includes(variant.status)) throw new HttpError(409,'product_reference_only')
    const product = await checked(db.from('products').select('id,status,legacy_source').eq('id',variant.product_id).maybeSingle(),'product_missing')
    if (!product.legacy_source && ['draft','pending_review','approved','published','unpublished'].includes(product.status)) return { variant, product }
    throw new HttpError(409,'product_reference_only')
  }
  const product = await draftProduct(db, variant.product_id)
  return { variant, product }
}

function compatibleOptions(variant, attributes) {
  const selected = Object.entries(attributes || {})
  const options = variant.options || {}
  if (!selected.every(([key, value]) => Array.isArray(options[key]) && options[key].includes(value))) return false
  if (selected.length === 0) return true
  return Array.isArray(variant.combinations) && variant.combinations.some(row =>
    Object.keys(row.attributes || {}).length === selected.length &&
    selected.every(([key, value]) => row.attributes?.[key] === value))
}

function marketIssue(error) {
  if(!error) return 'missing'
  if(error.httpStatus===429 || error.code==='provider_rate_limited') return 'limited'
  if([401,403].includes(error.httpStatus)) return 'access'
  if(['shipping_product_invalid','provider_not_found'].includes(error.code)) return 'product'
  if(error.code==='shipping_destination_unsupported') return 'destination'
  if(error.code==='shipping_methods_unavailable') return 'missing'
  return 'failed'
}

export function catalogService(db, actor, provider = providerAdapter) {
  const audit = async (operation, subject_id) =>
    checked(db.from('product_catalog_audit').insert({ actor_id: actor, operation, subject_id }))
  async function wallArtCandidates(sessionId, ids) {
    const session = await checked(db.from('product_discovery_sessions').select('created_by,artwork_id,criteria,state')
      .eq('id', sessionId).maybeSingle(), 'session_missing')
    if (session.created_by !== actor || !session.artwork_id || session.state === 'archived') {
      throw new HttpError(409, 'wall_art_session_invalid')
    }
    const candidates=[]
    for(let start=0;start<ids.length;start+=100) {
      candidates.push(...await checked(db.from('product_discovery_candidates')
        .select('id,provider_code,external_id,external_variant_id,catalog_snapshot,provider_catalog_variants(specification,provider_catalog_products(title,category))')
        .eq('session_id',sessionId).in('id',ids.slice(start,start+100))))
    }
    if (candidates.length !== ids.length) throw new HttpError(409, 'wall_art_candidate_invalid')
    return candidates
  }
  async function masterSources(artworkId) {
    const rows = await checked(db.from('print_asset_generations')
      .select('revision_id,size,effective_dpi,production_status,production_file_path,master_approved_at,master_source_ref,layout')
      .eq('artwork_id',artworkId).eq('is_current',true).eq('production_status','MASTER_READY'))
    return rows.flatMap(row=>{
      const layout=row.layout || {}
      const assessed=Number(row.master_source_ref?.effectiveDpi)
      const widthMm=Number(layout.paperWidthMm),heightMm=Number(layout.paperHeightMm)
      const effectiveDpi=assessed>0 ? assessed : Number(row.effective_dpi)
      const pixels=artworkGeometry({widthPx:layout.width,heightPx:layout.height})
      const canvas=artworkGeometry({widthPx:widthMm,heightPx:heightMm})
      const source=artworkGeometry({widthPx:layout.sourceWidth,heightPx:layout.sourceHeight})
      const outputDpi=Math.round(25.4*Math.min(Number(layout.width)/widthMm,Number(layout.height)/heightMm))
      if(!row.production_file_path || !(row.master_approved_at || assessed>0) || !(effectiveDpi>0 && outputDpi>0) ||
        !canvas.known || !pixels.known || Math.abs(pixels.aspectRatio/canvas.aspectRatio-1)>0.01) return []
      return [{revision_id:row.revision_id,size:row.size,effectiveDpi,outputDpi,widthMm,heightMm,
        orientation:canvas.orientation,sourceOrientation:source.orientation}]
    })
  }
  async function availableArtworkPrints(artworkId) {
    return availablePrintMetadata(db,artworkId,await checked(db.from('artwork_prints').select('id,artwork_id,size,size_code,is_active,orientation,border_unit,border_value,image_url,preview_is_prepared,print_gallery_image_id,print_provenance_image_id')
      .eq('artwork_id', artworkId).eq('is_active',true).not('size_code', 'is', null).order('id')))
  }
  async function inactiveVariants(productId,variantIds) {
    const rows=await checked(db.from('product_variants')
      .select('id,artwork_print_id,source:artwork_prints!product_variants_artwork_print_id_fkey(is_active)')
      .eq('product_id',productId).in('id',variantIds))
    return new Set(rows.filter(row=>row.artwork_print_id && row.source?.is_active!==true).map(row=>row.id))
  }
  function assertArtworkPrint(variant, prints, selectedId) {
    const matches=compatibleStudioPrints(variant,prints)
    const print=selectedId ? matches.find(row=>row.id===selectedId) : matches.length===1 ? matches[0] : null
    if (!print) throw new HttpError(409, 'studio_artwork_print_required')
    return print
  }
  function assertSource(variant,masters) {
    if(!sourceMasterMatches(variant,masters))throw new HttpError(409,'studio_master_required')
  }
  const native=providerNativeService(db,provider)
  const api = {
    ...native,
    nativeMatrixPage: input => native.nativeConfigure(input),
    async addNativeCandidate(input, matrixReads) {
      const session=await checked(db.from('product_discovery_sessions').select('created_by,criteria,state,artwork_id').eq('id',input.sessionId).maybeSingle(),'session_missing')
      if(session.created_by!==actor || !['open','review'].includes(session.state) || !session.criteria.providers?.includes(input.provider) || session.criteria.countries?.[0]!==input.country)throw new HttpError(409,'provider_not_in_session')
      const resolved=matrixReads && input.provider==='gelato'
        ? await native.resolveCachedMatrix(input,matrixReads) : await native.nativeResolve(input)
      const usesPrint = session.criteria.workflow === 'wall_art' || input.requireArtworkPrint === true
      const print = usesPrint ? assertArtworkPrint({...resolved.variant,attributes:commercialAttributes({...resolved.variant.attributes,...input.configuration},resolved.variant)},
        await availableArtworkPrints(session.artwork_id), input.artworkPrintId) : null
      if(!usesPrint && (input.requireValidatedMaster || session.criteria.requireValidatedMasters))
        assertSource({...resolved.variant,attributes:commercialAttributes({...resolved.variant.attributes,...input.configuration},resolved.variant)},
          await masterSources(session.artwork_id))
      const candidate=await api.addCandidate({...input,category:input.catalogId,nativeResolved:resolved})
      if (print) await checked(db.rpc('set_studio_print_selection',{_actor:actor,_session:input.sessionId,_candidate:candidate.id,
        _configuration:input.configuration || {},_artwork_print:print.id}))
      else await checked(db.rpc('set_studio_matrix_selection',{_actor:actor,_session:input.sessionId,_candidate:candidate.id,_configuration:input.configuration || {},_selected:true}))
      return {...candidate, artworkPrintId:print?.id || null}
    },
    async completeStudioDraftAttributes({variantId}){
      return checked(db.rpc('complete_studio_draft_attributes',{_actor:actor,_variant:variantId}))
    },
    async reviewStudioSelections({sessionId,rows,country,owner}) {
      const workspace=await checked(db.from('product_discovery_sessions').select('artwork_id,created_by,state')
        .eq('id',sessionId).maybeSingle(),'session_missing')
      if(workspace.created_by!==actor || !workspace.artwork_id || workspace.state==='archived')throw new HttpError(409,'wall_art_session_invalid')
      const ids=[...new Set(rows.map(row=>row.artworkPrintId))]
      const prints=await checked(db.from('artwork_prints').select('id,is_active')
        .eq('artwork_id',workspace.artwork_id).in('id',ids))
      const active=prints.filter(p=>p.is_active).map(p=>p.id)
      const variants=[]
      if(active.length)for(let offset=0;;offset+=200){
        const page=await checked(db.from('product_variants').select(`
          id,product_id,artwork_print_id,sku,status,allowed_countries,products!inner(title_es,status,artist_profile_id),
          provider_product_mappings(provider_code,external_id,external_variant_id,external_configuration),
          product_variant_attribute_values(attribute_code),price_book_entries(status,price_books(status,country,channel,segment))
        `).in('artwork_print_id',active).order('id').range(offset,offset+199))
        variants.push(...page)
        if(page.length<200)break
      }
      return reviewStudioRows(rows,prints,variants,country,owner)
    },
    async pinStudioVariants({sessionId,rows}) {
      const reads=new Map()
      const results=[]
      for(let start=0;start<rows.length;start+=4) {
        results.push(...await Promise.all(rows.slice(start,start+4).map(async row=>{
          try {
            const candidate=await api.addNativeCandidate({...row,sessionId,requireArtworkPrint:true},reads)
            return {id:candidate.id}
          } catch(error) {
            return {error:error.code==='P0001' ? error.message : error.code || 'catalog_unavailable'}
          }
        })))
      }
      return results
    },
    async studioPublicationRows({productId}) {
      const saves=await checked(db.from('wall_art_studio_saves')
        .select('product_discovery_sessions!inner(created_by)').contains('product_ids',[productId])
        .eq('product_discovery_sessions.created_by',actor))
      if (!saves.length) throw new HttpError(404,'studio_save_missing')
      const rows=[]
      for(let offset=0;;offset+=100) {
        const batch=await checked(db.from('product_variants').select('id,title,sku,status')
          .eq('product_id',productId).neq('status','archived').order('id').range(offset,offset+99))
        rows.push(...batch)
        if(batch.length<100)return rows
      }
    },
    async publishStudioVariants({productId,variantIds,bookId}) {
      const ids=[...new Set(variantIds)]
      const inactive=await inactiveVariants(productId,ids)
      const eligible=ids.filter(id=>!inactive.has(id))
      const results=eligible.length ? await checked(db.rpc(bookId ? 'publish_priced_studio_variants' : 'publish_studio_variants',{_actor:actor,_product:productId,_variants:eligible,...(bookId ? {_book:bookId} : {})})) : []
      return [...results,...[...inactive].map(variantId=>({variantId,published:false,problems:['studio_artwork_print_required']}))]
    },
    removeStudioSelection: input=>checked(db.rpc(input.artworkPrintId ? 'remove_studio_print_selection' : 'set_studio_matrix_selection',{_actor:actor,_session:input.sessionId,_candidate:input.candidateId,_configuration:input.configuration || {},...(input.artworkPrintId ? {_artwork_print:input.artworkPrintId} : {_selected:false})})),
    ...fulfillmentService(db, actor, provider),
    ...supplierIndexService(db,provider),
    async list({ offset = 0 }) {
      const [products, families, books] = await Promise.all([
        checked(db.from('products').select('id,sku,title_es,title_en,status,legacy_source,family_code')
          .order('created_at', { ascending: false }).order('id').range(offset, offset + 24)),
        checked(db.from('product_families').select('*').order('code')),
        checked(db.from('price_books').select('id,code,country,currency,status,name,channel,segment,valid_from,valid_to').order('code')),
      ])
      return { products, families, books, nextOffset: products.length === 25 ? offset + 25 : null }
    },
    artworkSearch: ({query}) => searchStudioArtworks(db,query),
    async artworkAssets({ artworkId }) {
      const [artwork, assets, revisions, availablePrints] = await Promise.all([
        checked(db.from('artworks').select('id,title,title_en,sku,primary_image_url,dimensions,version_parent_id,version_kind,is_historical_version').eq('id', artworkId).maybeSingle(), 'artwork_missing'),
        checked(db.from('art_assets').select('id,asset_type,width_px,height_px,dpi,public_url,processing_status').eq('artwork_id', artworkId).limit(50)),
        masterSources(artworkId),
        availableArtworkPrints(artworkId),
      ])
      return { artwork, assets, revisions, availablePrints,sourceGeometry:await printImageMetadata(artwork.primary_image_url) }
    },
    async registerProductionAsset({ revisionId }) {
      const revision = await checked(db.from('print_asset_generations').select('artwork_id,production_file_path,layout,effective_dpi')
        .eq('revision_id', revisionId).eq('production_status','MASTER_READY').maybeSingle(), 'production_master_missing')
      const layout = revision.layout || {}
      const row = await checked(db.from('art_assets').upsert({
        artwork_id: revision.artwork_id, storage_bucket: 'print-masters', storage_path: revision.production_file_path,
        asset_type: 'production_derivative', visibility: 'private', dpi: revision.effective_dpi,
        width_px: layout.width || null, height_px: layout.height || null,
      }, { onConflict: 'storage_bucket,storage_path,version' }).select('id,asset_type,width_px,height_px,dpi').single())
      await audit('register_production_asset', row.id)
      return row
    },
    async productDetails({ productId }) {
      // Opening a product only reads stored data. Publication checks are explicit.
      const [product, variants, artworks, family, media] = await Promise.all([
        checked(db.from('products').select('*').eq('id', productId).maybeSingle(), 'product_missing'),
        checked(db.from('product_variants').select('*,product_variant_attribute_values(*),provider_product_mappings(*),price_book_entries(*),wall_art_mockups(*),product_variant_assets(asset_id,role,is_primary,source,commercial,display_order,alt_es,alt_en,verified_at,art_assets(public_url))').eq('product_id', productId).order('sku')),
        checked(db.from('artwork_products').select('relationship_type,artworks(id,sku,title,primary_image_url,version_parent_id,version_kind,is_historical_version)').eq('product_id', productId)),
        checked(db.from('product_attributes').select('*,product_attribute_values(*),product_family_attributes(family_code)').order('code')),
        checked(db.from('product_media').select('asset_id,art_assets(public_url)').eq('product_id',productId)),
      ])
      const productionAssets = Object.fromEntries(variants
        .filter(row=>row.wall_art_mockups && row.provider_product_mappings.some(mapping=>mapping.production_asset_id))
        .map(row=>[row.id,'linked']))
      async function loadSelections() {
        const rows = []
        for (let i=0;i<variants.length;i+=40) {
          rows.push(...await checked(db.from('product_discovery_selections').select('candidate_id,product_variant_id,configuration,product_discovery_candidates(id,provider_code,external_id,external_variant_id,catalog_snapshot,session_id,provider_catalog_variants(external_sku))').in('product_variant_id',variants.slice(i,i+40).map(row=>row.id))))
        }
        return rows
      }
      const [selections,studioSaves,originals,defaultMockups]=await Promise.all([
        loadSelections(),
        checked(db.from('wall_art_studio_saves').select('session_id,product_discovery_sessions(artwork_id,source_asset_id,criteria,state)').contains('product_ids',[productId])),
        artworks.some(row=>row.artworks?.version_parent_id) ? checked(db.from('artworks').select('id,title,sku').in('id',artworks.flatMap(row=>row.artworks?.version_parent_id ? [row.artworks.version_parent_id] : []))) : [],
        variants.length ? checked(db.rpc('fine_art_studio_default_mockups',{_variants:variants.map(row=>row.id)})) : [],
      ])
      for(const row of variants)row.default_commercial_mockup=defaultMockups.find(mockup=>mockup.variant_id===row.id) || null
      const sourceParents=studioSaves.flatMap(save=>save.product_discovery_sessions?.criteria?.sourceArtwork?.parentId || []).filter(id=>!originals.some(row=>row.id===id))
      if(sourceParents.length)originals.push(...await checked(db.from('artworks').select('id,title,sku').in('id',sourceParents)))
      const handoffIssues=[]
      for(const save of studioSaves) {
        const source=save.product_discovery_sessions
        if(source?.artwork_id && !artworks.some(row=>row.artworks?.id===source.artwork_id))handoffIssues.push('studio_artwork_missing')
        if(!selections.length)handoffIssues.push('studio_candidate_missing')
      }
      for(const selection of selections) {
        const candidate=selection.product_discovery_candidates
        const variant=variants.find(row=>row.id===selection.product_variant_id)
        if(!candidate || !variant?.provider_product_mappings.some(mapping=>mapping.provider_code===candidate.provider_code && mapping.external_id===candidate.external_id && mapping.external_variant_id===candidate.external_variant_id && JSON.stringify(Object.entries(mapping.external_configuration || {}).sort())===JSON.stringify(Object.entries(selection.configuration || {}).sort())))handoffIssues.push('studio_mapping_missing')
      }
      return { product, variants, artworks, media, selections,studioSaves,originals,handoffIssues:[...new Set(handoffIssues)],readiness:{},productionAssets,attributes: family.filter(attr => attr.product_family_attributes.some(row => row.family_code === product.family_code)) }
    },
    categories: input => provider(input.provider).categories(input),
    searchCatalog: input => provider(input.provider).search(input),
    inspectProduct: input => provider(input.provider).product(input.externalId, input),
    async studioVariantCost({provider:name,variantId,country,currency}) {
      if (!studioCapabilities[name].destinationPricing) return { manufacturingMinor:null }
      return provider(name).marketPrice({variantId,country,currency})
    },
    async quoteStudioMarket({productId,bookId,variantIds}) {
      const book=await checked(db.from('price_books').select('*').eq('id',bookId).maybeSingle(),'book_missing')
      const now=Date.now()
      if (!['active','draft'].includes(book.status) || book.channel!=='storefront' || book.segment || !book.country ||
        !fineArtCurrencies.includes(book.currency) || Date.parse(book.valid_from)>now || Date.parse(book.valid_to)<=now)
        throw new HttpError(409,'price_book_unavailable')
      const ids=[...new Set(variantIds)]
      const targets=await checked(db.rpc('studio_gelato_market_targets',{_product:productId,_variants:ids}))
      const byVariant=new Map()
      for(const row of targets) {
        byVariant.set(row.variant_id,byVariant.has(row.variant_id) ? null : row)
      }
      const uids=[...new Set([...byVariant.values()].filter(Boolean).map(row=>row.uid))]
      const market={country:book.country,currency:book.currency}
      const gelato=provider('gelato')
      const rates=new Map()
      async function fetchRates(variantIds) {
        try {
          const data=await gelato.marketShipping({...market,variantIds})
          for(const uid of variantIds) rates.set(uid,{rate:data?.[uid]})
        } catch(error) {
          for(const uid of variantIds) rates.set(uid,{error})
        }
      }
      const batch=uids.length ? fetchRates(uids) : null
      const costs=new Map()
      for(let offset=0;offset<uids.length;offset+=4) {
        await Promise.all(uids.slice(offset,offset+4).map(async uid=>{
          try { costs.set(uid,await gelato.marketPrice({...market,variantId:uid})) }
          catch(error) { costs.set(uid,{error}) }
        }))
      }
      await batch
      // A single unsupported UID can invalidate the entire shipment request.
      const retry=uids.filter(uid=>{
        const {rate,error}=rates.get(uid)
        if(uids.length<2 || rate || costs.get(uid)?.manufacturingMinor==null) return false
        return !error || ([400,422].includes(error.httpStatus) &&
          ['shipping_product_invalid','shipping_methods_unavailable','shipping_provider_rejected'].includes(error.code))
      })
      for(let i=0;i<retry.length;i+=3) {
        const group=retry.slice(i,i+3)
        await Promise.all(group.map(uid=>fetchRates([uid])))
        if(group.some(uid=>[401,403,429].includes(rates.get(uid).error?.httpStatus) ||
          rates.get(uid).error?.code==='shipping_provider_transient')) break
      }
      const outcomes=new Map()
      const quotes=[]
      for(const id of ids) {
        const target=byVariant.get(id)
        const cost=costs.get(target?.uid)
        const {rate,error:shippingError}=rates.get(target?.uid) || {}
        const manufacturingMinor=Number.isSafeInteger(cost?.manufacturingMinor) && cost.manufacturingMinor>=0 &&
          (!cost.currency || cost.currency===book.currency) && (!cost.country || cost.country===book.country)
          ? cost.manufacturingMinor : null
        const shippingMinor=rate?.shippingCurrency===book.currency && Number.isSafeInteger(rate.shippingMinor) &&
          rate.shippingMinor>=0 && Date.parse(rate.shippingExpiry)>Date.now() ? rate.shippingMinor : null
        if (!target) {
          outcomes.set(id,{variantId:id,status:'unconfigured'})
        } else if (manufacturingMinor==null || shippingMinor==null) {
          const failed=(cost?.error && cost.error.code!=='provider_not_found') ||
            (shippingError && !['shipping_destination_unsupported','shipping_product_invalid','shipping_methods_unavailable'].includes(shippingError.code)) ||
            (rate && shippingMinor==null)
          outcomes.set(id,{variantId:id,status:failed?'quote_failed':'unavailable',manufacturingMinor,shippingMinor,
            manufacturingIssue:manufacturingMinor==null ? marketIssue(cost?.error) : null,
            shippingIssue:shippingMinor==null ? marketIssue(shippingError) : null})
        } else {
          quotes.push({candidate_id:target.candidate_id,created_by:actor,country:book.country,currency:book.currency,
            manufacturing_minor:cost.manufacturingMinor,shipping_minor:rate.shippingMinor,expires_at:rate.shippingExpiry,
            options:{kind:'studio_market',variantId:id,mappingId:target.mapping_id,uid:target.uid,shippingKind:rate.shippingKind}})
        }
      }
      if(quotes.length) {
        const stored=await checked(db.from('provider_quotes').insert(quotes)
          .select('id,options,manufacturing_minor,shipping_minor,expires_at'))
        for(const q of stored) outcomes.set(q.options.variantId,{variantId:q.options.variantId,status:'quoted',quoteId:q.id,
          manufacturingMinor:q.manufacturing_minor,shippingMinor:q.shipping_minor,expiresAt:q.expires_at,shippingKind:q.options.shippingKind})
      }
      return ids.map(id=>outcomes.get(id))
    },
    async enableStudioMarket({productId,bookId,rows}) {
      const results=[]
      for(const row of rows) {
        const {data,error}=await db.rpc('enable_studio_gelato_market',{_actor:actor,_product:productId,_variant:row.variantId,
          _book:bookId,_quote:row.quoteId,_amount:row.amountMinor})
        results.push(error ? {variantId:row.variantId,error:error.code==='P0001' ? error.message : 'market_save_failed'}
          : {variantId:row.variantId,priceEntryId:data})
      }
      return results
    },
    async wallArtCosts({ sessionId, country, currency, candidateIds, destination }) {
      const candidates = await wallArtCandidates(sessionId, [...new Set(candidateIds)])
      const gelato = candidates.filter(row=>row.provider_code==='gelato')
      const shipping = async () => {
        const shippingByCandidate = new Map()
        const eligible = []
        const failure = error => ({
          shippingMinor:null,shippingError:true,
          shippingErrorCode:shippingErrorCodes.has(error?.code) ? error.code : 'shipping_response_invalid',
          ...(Number.isInteger(error?.httpStatus) ? {shippingProviderStatus:error.httpStatus} : {}),
        })
        for (const candidate of gelato) {
          const pinned=candidate.catalog_snapshot?.variant
          const spec=candidate.provider_catalog_variants?.specification
          if (!candidate.external_variant_id || (pinned?.externalVariantId && pinned.externalVariantId!==candidate.external_variant_id)) {
            shippingByCandidate.set(candidate.id,failure({code:'shipping_product_invalid'}))
          } else if (!studioCountryAllowed({countries:pinned?.countries ?? spec?.countries},country)) {
            shippingByCandidate.set(candidate.id,failure({code:'shipping_destination_unsupported'}))
          } else eligible.push(candidate)
        }
        if (!eligible.length) return shippingByCandidate
        if (!destination) {
          try {
            const rates=await provider('gelato').marketShipping({variantIds:eligible.map(row=>row.external_variant_id),country,currency})
            for (const row of eligible) shippingByCandidate.set(row.id,rates[row.external_variant_id] || failure({code:'shipping_methods_unavailable'}))
          } catch (error) {
            for (const row of eligible) shippingByCandidate.set(row.id,failure(error))
          }
          return shippingByCandidate
        }
        const {firstName,lastName,email,...address}=destination
        if (![address.line1,address.city,address.postalCode,firstName,lastName,email].every(Boolean) ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          (['AU','CA','US'].includes(country) && !address.region)) {
          for (const row of eligible) shippingByCandidate.set(row.id,failure({code:'shipping_address_invalid'}))
          return shippingByCandidate
        }
        for (let offset=0;offset<eligible.length;offset+=4) {
          await Promise.all(eligible.slice(offset,offset+4).map(async row=>{
            try {
              const quote=await provider('gelato').quote({variantId:row.external_variant_id,currency,quantity:1,
                destination:{...address,country},recipient:{firstName,lastName,email}})
              shippingByCandidate.set(row.id,{shippingMinor:quote.shippingMinor,shippingCurrency:quote.currency,
                shippingExpiry:quote.expiresAt,shippingKind:'address',shippingError:false})
            } catch (error) {
              shippingByCandidate.set(row.id,failure(error))
            }
          }))
        }
        return shippingByCandidate
      }
      const shippingPromise=shipping()
      const costs = []
      for (let offset = 0; offset < candidates.length; offset += 4) {
        costs.push(...await Promise.all(candidates.slice(offset, offset + 4).map(async candidate => {
          try {
            if (!studioCapabilities[candidate.provider_code]?.destinationPricing) {
              return { candidateId:candidate.id,error:'country_price_unsupported' }
            }
            const result = await provider(candidate.provider_code).marketPrice({ variantId: candidate.external_variant_id, country, currency })
            return { candidateId: candidate.id, ...result }
          } catch (error) {
            if (!error.code) throw error
            return { candidateId: candidate.id, error: error.code }
          }
        })))
      }
      const shippingByCandidate = await shippingPromise
      return costs.map(cost=>({...cost,...shippingByCandidate.get(cost.candidateId)}))
    },
    async saveWallArtDrafts({ sessionId, products }) {
      const variants = products.flatMap(product => product.variants)
      const ids = [...new Set(variants.map(variant => variant.candidateId))]
      const keys = variants.map(variant=>variant.candidateId+':'+(variant.artworkPrintId || '')+JSON.stringify(Object.entries(variant.configuration || {}).sort()))
      if (new Set(keys).size !== keys.length || variants.some(item =>
        new Set(item.prices.map(price => price.bookId)).size !== item.prices.length)) {
        throw new HttpError(400, 'wall_art_selection_invalid')
      }
      const workspace=await checked(db.from('product_discovery_sessions').select('created_by,artwork_id,criteria,state').eq('id',sessionId).maybeSingle(),'session_missing')
      if(workspace.created_by!==actor || !workspace.artwork_id || workspace.state==='archived')throw new HttpError(409,'wall_art_session_invalid')
      if(workspace.state==='drafted') {
        const saved=await checked(db.from('wall_art_studio_saves').select('product_ids').eq('session_id',sessionId).maybeSingle(),'studio_save_missing')
        return saved.product_ids
      }
      const candidates = new Map((await wallArtCandidates(sessionId,ids)).map(candidate=>[candidate.id,candidate]))
      await native.verifyMatrixSelections(variants.flatMap(item=>{
        const candidate=candidates.get(item.candidateId),snapshot=candidate.catalog_snapshot
        return snapshot?.mode==='native_v1' && snapshot.presentation?.version && !(Date.parse(snapshot.matrixExpiresAt)>Date.now()) ? [{provider:candidate.provider_code,snapshot,externalId:candidate.external_id,variantId:candidate.external_variant_id,configuration:item.configuration,country:workspace.criteria?.countries?.[0]}] : []
      }))
      const nativeBooks=[...new Set(variants.filter(item=>candidates.get(item.candidateId)?.catalog_snapshot?.mode==='native_v1').flatMap(item=>item.prices.map(price=>price.bookId)))]
      const nativeMarkets=nativeBooks.length ? new Map((await checked(db.from('price_books').select('id,country').in('id',nativeBooks))).map(book=>[book.id,book.country])) : new Map()
      const availablePrints = await availableArtworkPrints(workspace.artwork_id)
      const productGroups=new Set()
      const ready = products.map(product => {
        const groups = new Set()
        const variants = product.variants.map(item=>{
          const row = candidates.get(item.candidateId)
          const catalogId=row.catalog_snapshot?.catalogId || row.provider_catalog_variants.provider_catalog_products?.category
          const variant = physicalVariant(row.catalog_snapshot?.variant || row.provider_catalog_variants.specification,row.provider_code,catalogId)
          if(variant.exclusion || (row.provider_code==='gelato' && isUnrelatedProduct(row.external_id)))throw new HttpError(409,'native_configuration_changed')
          const catalog = row.provider_catalog_variants.provider_catalog_products
          const group = row.catalog_snapshot?.groupKey ? {id:row.catalog_snapshot.groupKey,group:row.catalog_snapshot.family} : studioGroup(row.provider_code,{ externalId:row.external_id,title:catalog?.title || variant.title,category:catalog?.category })
          const configuration = item.configuration || {}
          if(row.catalog_snapshot?.mode==='native_v1' && item.prices.some(price=>!studioCountryAllowed(variant,nativeMarkets.get(price.bookId))))throw new HttpError(409,'provider_variant_unavailable')
          if (!group || group.group !== product.group || !compatibleOptions(variant,configuration) ||
              (variant.combinations?.length && !Object.keys(configuration).length)) throw new HttpError(400,'wall_art_selection_invalid')
          groups.add(group.id)
          const normalized = row.catalog_snapshot?.mode==='native_v1' ? commercialAttributes({...variant.attributes,...configuration},variant) : {
            ...(row.provider_code==='gelato' && row.catalog_snapshot?.mode!=='native_v1' ? gelatoSeries(row.external_id).attributes : {}),
            ...describeStudioVariant({...variant,attributes:{...variant.attributes,...configuration}}),
          }
          const choice = workspace.criteria.matrixSelections?.find(entry=>entry.candidateId===item.candidateId && (!item.artworkPrintId || entry.artworkPrintId===item.artworkPrintId) &&
            JSON.stringify(Object.entries(entry.configuration || {}).sort())===JSON.stringify(Object.entries(configuration).sort()))
          const selectedPrintId = choice?.artworkPrintId || item.artworkPrintId
          if (choice?.artworkPrintId && item.artworkPrintId && choice.artworkPrintId !== item.artworkPrintId)
            throw new HttpError(409, 'studio_artwork_print_required')
          const print = assertArtworkPrint({...variant,attributes:normalized}, availablePrints, selectedPrintId)
          if (variantOrientation({...variant,attributes:normalized}).conflict) throw new HttpError(409,'studio_orientation_conflict')
          return { ...item,artworkPrintId:print.id,sourceSnapshot:row.catalog_snapshot,configuration,attributes:{...normalized,
            commercial_family:commercialFamily(row.provider_code,catalogId,variant.attributes,row.external_id,group.group),
            ...(variant.physical?.exterior?{exterior_width_mm:String(variant.physical.exterior.widthMm),exterior_height_mm:String(variant.physical.exterior.heightMm)}:{}),
            jbu_border:printBorderLabel(print)},title:[normalized.size || group.name || product.titleEs,printBorderLabel(print)].join(' · ') }
        })
        if (groups.size !== 1 || productGroups.has([...groups][0])) throw new HttpError(400,'wall_art_selection_invalid')
        productGroups.add([...groups][0])
        return { ...product, variants,family:wallArtProductFamily(product.group) }
      })
      try {
        return await checked(db.rpc('save_wall_art_studio', { _actor: actor, _session: sessionId, _products: ready }))
      } catch (error) {
        if(error.code==='57014')throw new HttpError(504,'studio_draft_timeout')
        throw error
      }
    },
    async listSessions({ offset = 0 }) {
      return checked(db.from('product_discovery_sessions').select('*,artworks(title,sku),wall_art_studio_saves(product_ids)').eq('created_by',actor).order('created_at', { ascending: false }).range(offset, offset + 24))
    },
    async resumeSession({ sessionId }) {
      const session=await checked(db.from('product_discovery_sessions').select('*').eq('id',sessionId).maybeSingle(),'session_missing')
      if(session.created_by!==actor)throw new HttpError(404,'session_missing')
      const manifest=session.criteria?.matrixSelections
      let query=db.from('product_discovery_candidates').select('*,provider_catalog_variants(external_sku,specification),product_discovery_selections(product_variant_id,configuration),provider_quotes(id,country,currency,manufacturing_minor,shipping_minor,tax_minor,expires_at,options)').eq('session_id',sessionId)
      if(Array.isArray(manifest) && !manifest.length)return {session,candidates:[]}
      const manifestIds=Array.isArray(manifest) ? new Set(manifest.map(row=>row.candidateId)) : null
      const candidates=[]
      query=query.order('created_at').order('id')
      for(let offset=0;;offset+=100) {
        const batch=await checked(query.range(offset,offset+99))
        candidates.push(...batch.filter(row=>!manifestIds || manifestIds.has(row.id)))
        if(batch.length<100)break
      }
      return {session,candidates:candidates.map(candidate=>({...candidate,provider_catalog_variants:{...candidate.provider_catalog_variants,specification:candidate.catalog_snapshot?.variant || candidate.provider_catalog_variants.specification},provider_quotes:(candidate.provider_quotes || []).filter(quote=>!quote.options?.fulfillmentJobId)}))}
    },
    async createSession({ artworkId, sourceAssetId, ...criteria }) {
      if(artworkId) {
        const source=await checked(db.from('artworks').select('id,primary_image_url,version_parent_id,version_kind').eq('id',artworkId).maybeSingle(),'artwork_missing')
        criteria.sourceArtwork={id:source.id,parentId:source.version_parent_id || null,versionKind:source.version_kind || null}
        criteria.previewImage={url:source.primary_image_url,source:'artwork_primary',artworkId:source.id}
      }
      if (sourceAssetId) {
        const asset = await checked(db.from('art_assets').select('artwork_id,visibility').eq('id', sourceAssetId).maybeSingle(), 'asset_missing')
        if (!artworkId || asset.artwork_id !== artworkId || asset.visibility !== 'private') throw new HttpError(400, 'source_asset_mismatch')
      }
      const session = await checked(db.from('product_discovery_sessions').insert({
        artwork_id: artworkId, source_asset_id: sourceAssetId, criteria, created_by: actor,
      }).select().single())
      await audit('open_discovery', session.id)
      return session
    },
    async addCandidate({ sessionId, provider: name, externalId, variantId, category, offset,revision,groupKey,nativeResolved }) {
      const session = await checked(db.from('product_discovery_sessions').select('*').eq('id', sessionId).maybeSingle(), 'session_missing')
      if (session.created_by !== actor || session.state === 'archived' || !session.criteria.providers?.includes(name)) throw new HttpError(409, 'provider_not_in_session')
      if(session.criteria.workflow==='wall_art' && !nativeResolved && (!revision || !groupKey))throw new HttpError(409,'supplier_index_required')
      const indexed=nativeResolved || (revision && groupKey ? await indexedCandidate(db,{provider:name,externalId,variantId,revision,groupKey}) : null)
      const product = indexed?.product || await provider(name).product(externalId, { offset })
      const variant = product.variants.find(row => row.externalVariantId === variantId)
      if (!variant || product.externalId !== externalId) throw new HttpError(400, 'provider_variant_mismatch')
      const countries = indexed ? variant.countries : name === 'gelato' ? product.supportedCountries : variant.countries
      if (session.criteria.workflow === 'wall_art' && !studioCountryAllowed({countries},session.criteria.countries?.[0])) {
        throw new HttpError(409,'provider_variant_unavailable')
      }
      const asset = session.source_asset_id && await checked(db.from('art_assets').select('width_px,height_px')
        .eq('id', session.source_asset_id).maybeSingle())
      const required = variant.printAreas?.filter(area => area.required)
      const area = required?.length === 1 ? required[0] : null
      const compatibility = analyzeCompatibility({ widthPx: asset?.width_px, heightPx: asset?.height_px }, {
        widthMm: area?.widthMm, heightMm: area?.heightMm, minimumDpi: area?.recommendedDpi,
        // Current responses don't establish whether this area includes bleed.
        bleedMm: null, printableAreaVerified: Boolean(area),
      })
      if (area?.widthMm && area?.heightMm && asset?.width_px && asset?.height_px) {
        const optimisticDpi = Math.floor(25.4 * Math.min(asset.width_px / area.widthMm, asset.height_px / area.heightMm))
        compatibility.optimisticDpi = optimisticDpi
        if (area.recommendedDpi && optimisticDpi < area.recommendedDpi) compatibility.status = 'requires_validation'
      }
      const spec = Object.fromEntries(Object.entries(product).filter(([key]) => key !== 'variants'))
      if(!indexed || nativeResolved)await checked(db.from('provider_catalog_products').upsert({
        provider_code: name, external_id: externalId, title: product.title, category: product.category || category,
        specification: spec, synced_at: new Date().toISOString(),
      },nativeResolved ? {onConflict:'provider_code,external_id',ignoreDuplicates:true} : {}))
      if(!indexed || nativeResolved)await checked(db.from('provider_catalog_variants').upsert({
        provider_code: name, external_id: externalId, external_variant_id: variantId, external_sku: variant.sku, specification: { ...variant,countries },
      },nativeResolved ? {onConflict:'provider_code,external_id,external_variant_id',ignoreDuplicates:true} : {}))
      await checked(db.from('product_discovery_candidates').upsert({
        session_id: sessionId, provider_code: name, external_id: externalId, external_variant_id: variantId, compatibility,catalog_snapshot:indexed?.snapshot || {variant:{...variant,countries}},
      }, { onConflict: 'session_id,provider_code,external_id,external_variant_id', ignoreDuplicates: true }))
      const row = await checked(db.from('product_discovery_candidates').select('*').eq('session_id', sessionId)
        .eq('provider_code', name).eq('external_id', externalId).eq('external_variant_id', variantId).single())
      if(indexed && (row.catalog_snapshot?.groupKey!==indexed.snapshot.groupKey || fingerprint(row.catalog_snapshot?.variant)!==fingerprint(indexed.snapshot.variant))) {
        if(nativeResolved && row.catalog_snapshot?.groupKey===indexed.snapshot.groupKey)return checked(db.rpc('refresh_studio_candidate',{_actor:actor,_candidate:row.id,_snapshot:indexed.snapshot,_compatibility:compatibility}))
        throw new HttpError(409,'candidate_revision_changed')
      }
      await audit('save_discovery_candidate', row.id)
      return row
    },
    async validateCompatibility({ candidateId, ...requirements }) {
      const candidate = await candidateDetails(db, candidateId)
      const session = await checked(db.from('product_discovery_sessions').select('source_asset_id,state')
        .eq('id', candidate.session_id).maybeSingle(), 'session_missing')
      if (!session.source_asset_id || session.state === 'archived') throw new HttpError(409, 'source_asset_required')
      const asset = await checked(db.from('art_assets').select('width_px,height_px')
        .eq('id', session.source_asset_id).maybeSingle(), 'asset_missing')
      const compatibility = { ...analyzeCompatibility({ widthPx: asset.width_px, heightPx: asset.height_px }, requirements),
        validatedBy: actor, validatedAt: new Date().toISOString(), requirements }
      await checked(db.from('product_discovery_candidates').update({ compatibility }).eq('id', candidateId))
      await audit('validate_candidate_compatibility', candidateId)
      return compatibility
    },
    async quoteCandidate({ candidateId, ...input }) {
      const candidate = await candidateDetails(db, candidateId)
      if (!compatibleOptions(candidate.provider_catalog_variants.specification, input.attributes)) {
        throw new HttpError(400, 'unverified_provider_configuration')
      }
      const quote = await provider(candidate.provider_code).quote({ ...input, variantId: candidate.external_variant_id })
      // Address inputs are used for the request only.
      const row = await checked(db.from('provider_quotes').insert({
        candidate_id: candidateId, country: quote.country, currency: quote.currency,
        manufacturing_minor: quote.manufacturingMinor, shipping_minor: quote.shippingMinor, tax_minor: quote.taxMinor,
        quoted_at: quote.quotedAt, expires_at: quote.expiresAt, options: { quantity: input.quantity, methods: quote.options,
          attributes: input.attributes || {} }, created_by: actor,
      }).select().single())
      await audit('quote_candidate', row.id)
      return row
    },
    async proposePrice({ quoteId, currency, policy, assumedTaxMinor, fx }) {
      const row = await checked(db.from('provider_quotes').select('*').eq('id', quoteId).maybeSingle(), 'quote_missing')
      if (row.options.fulfillmentJobId || row.options.quantity !== 1) throw new HttpError(409, 'single_unit_quote_required')
      if (row.tax_minor == null && assumedTaxMinor == null) throw new HttpError(400, 'explicit_tax_assumption_required')
      try {
        const result = proposePrice({ quote: { currency: row.currency, expiresAt: row.expires_at,
          manufacturingMinor: row.manufacturing_minor, shippingMinor: row.shipping_minor,
          taxMinor: row.tax_minor ?? assumedTaxMinor }, currency, policy, fx })
        return { ...result, quoteId, country: row.country, assumptions: { ...result.assumptions,
          taxMinor: row.tax_minor ?? assumedTaxMinor, taxEstimated: row.tax_minor == null } }
      } catch (error) {
        throw new HttpError(422, error.message)
      }
    },
    async createDraft({ artworkId, candidateId, quoteId, product, variant }) {
      return checked(db.rpc('create_catalog_product_draft', {
        _actor: actor, _product: product, _variant: variant, _artwork: artworkId || null, _candidate: candidateId || null, _quote: quoteId || null,
      }))
    },
    async editProduct({ productId, titleEs, titleEn, descriptionEs, descriptionEn }) {
      await draftProduct(db, productId)
      const row = await checked(db.from('products').update({ title_es: titleEs, title_en: titleEn ?? null,
        description_es: descriptionEs ?? null, description_en: descriptionEn ?? null, updated_at: new Date().toISOString() })
        .eq('id', productId).eq('status','draft').select('id').maybeSingle(), 'product_missing')
      await audit('edit_product_draft', row.id)
      return row
    },
    async addVariant({ productId, variant }) {
      await draftProduct(db, productId)
      const row = await checked(db.from('product_variants').insert({
        product_id: productId, sku: variant.sku, fulfillment_type: variant.fulfillmentType, inventory_policy: variant.inventoryPolicy,
      }).select('id').single())
      await audit('add_variant', row.id)
      return row
    },
    async setVariantAttribute({ variantId, attribute, value }) {
      const { product } = await writableVariant(db, variantId)
      const selected=await checked(db.from('product_discovery_selections').select('candidate_id,product_discovery_candidates(catalog_snapshot)').eq('product_variant_id',variantId).limit(1).maybeSingle())
      if(selected?.product_discovery_candidates?.catalog_snapshot?.presentation?.version)throw new HttpError(409,'configured_variant_attribute_locked')
      const link = await checked(db.from('product_family_attributes').select('product_attributes(value_type)')
        .eq('family_code', product.family_code).eq('attribute_code', attribute).maybeSingle(), 'attribute_not_applicable')
      const type = link.product_attributes.value_type
      const columns = { text_value: null, enum_value: null, number_value: null, boolean_value: null }
      const valid = typeof value === 'string' && ['string','enum'].includes(type) ? (type === 'enum' ? 'enum_value' : 'text_value')
        : typeof value === 'number' && (type === 'number' || (type === 'measurement' && value > 0)) ? 'number_value'
        : typeof value === 'boolean' && type === 'boolean' ? 'boolean_value' : null
      if (!valid) throw new HttpError(400, 'invalid_attribute_value')
      await checked(db.from('product_variant_attribute_values').upsert({ variant_id: variantId, attribute_code: attribute, ...columns, [valid]: value }))
      await audit('set_variant_attribute', variantId)
      return { saved: true }
    },
    async addPriceDraft({ bookId, variantId, amountMinor, validFrom, validTo, proposal }) {
      await writableVariant(db, variantId, true)
      const book = await checked(db.from('price_books').select('status,currency,country').eq('id', bookId).maybeSingle(), 'book_missing')
      if (!['draft','active'].includes(book.status)) throw new HttpError(409, 'price_book_unavailable')
      let proposalData = null
      if (proposal) {
        proposalData = await api.proposePrice({ ...proposal, currency: book.currency })
        const quote = await checked(db.from('provider_quotes').select('candidate_id,options').eq('id', proposal.quoteId).maybeSingle(), 'quote_missing')
        const selected = await checked(db.from('product_discovery_selections').select('product_variant_id')
          .eq('candidate_id', quote.candidate_id).eq('product_variant_id', variantId).eq('configuration', JSON.stringify(quote.options.attributes || {}))
          .maybeSingle(), 'proposal_variant_mismatch')
        if (!selected || proposalData.country !== book.country) throw new HttpError(409, 'proposal_market_mismatch')
      }
      const row = await checked(db.from('price_book_entries').insert({
        price_book_id: bookId, product_variant_id: variantId, amount_minor: amountMinor, valid_from: validFrom, valid_to: validTo,
        provider_quote_id: proposal?.quoteId, proposal_assumptions: proposalData,
      }).select('id').single())
      await audit('create_price_draft', row.id)
      return row
    },
    async setVariantCountries({ variantId, countries }) {
      await writableVariant(db, variantId, true)
      await checked(db.from('product_variants').update({ allowed_countries: [...new Set(countries)] })
        .eq('id',variantId).in('status',['draft','ready']).select('id').maybeSingle(),'variant_missing')
      await audit('set_variant_countries', variantId)
      return { saved: true }
    },
    async linkArtwork({ productId, artworkId, primary }) {
      await draftProduct(db, productId)
      await checked(db.from('artwork_products').upsert({ artwork_id: artworkId, product_id: productId,
        relationship_type: 'featured', is_primary: primary === true }))
      await audit('link_product_artwork', productId)
      return { saved: true }
    },
    async addArtworkPhoto({ productId, artworkId }) {
      await draftProduct(db, productId)
      await checked(db.from('artwork_products').select('artwork_id').eq('product_id', productId)
        .eq('artwork_id', artworkId).limit(1).maybeSingle(), 'artwork_not_linked')
      const artwork = await checked(db.from('artworks').select('primary_image_url').eq('id', artworkId).maybeSingle(), 'artwork_missing')
      if (!artwork.primary_image_url) throw new HttpError(409, 'public_image_required')
      const asset = await checked(db.from('art_assets').upsert({ artwork_id: artworkId, asset_type: 'original_photo',
        visibility: 'public', public_url: artwork.primary_image_url }, { onConflict: 'artwork_id,public_url,asset_type' }).select('id').single())
      await checked(db.from('product_media').upsert({ product_id: productId, asset_id: asset.id }))
      await audit('add_product_photo', productId)
      return { saved: true }
    },
    async linkProviderCandidate({ variantId, candidateId }) {
      const variant = await checked(db.from('product_variants').select('id,product_id').eq('id',variantId).maybeSingle(), 'variant_missing')
      const candidate = await candidateDetails(db, candidateId)
      const session = await checked(db.from('product_discovery_sessions').select('artwork_id').eq('id',candidate.session_id).maybeSingle(), 'session_missing')
      if (!session.artwork_id || candidate.compatibility.status === 'incompatible') throw new HttpError(409, 'incompatible_candidate')
      await checked(db.from('artwork_products').select('artwork_id').eq('artwork_id',session.artwork_id)
        .eq('product_id',variant.product_id).limit(1).maybeSingle(), 'artwork_not_linked')
      await checked(db.from('provider_product_mappings').upsert({
        product_variant_id: variant.id, provider_code: candidate.provider_code, external_id: candidate.external_id,
        external_variant_id: candidate.external_variant_id,
      }, { onConflict: 'product_variant_id,provider_code,external_id,external_variant_id', ignoreDuplicates: true }))
      await audit('link_provider_candidate', variant.id)
      return { saved: true }
    },
    async enableMapping({ mappingId, assetId, countries }) {
      const row = await checked(db.from('provider_product_mappings')
        .select('provider_code,provider_catalog_variants(specification)').eq('id',mappingId).maybeSingle(), 'mapping_missing')
      const areas = row.provider_catalog_variants?.specification?.printAreas
      if (row.provider_code === 'prodigi' && (!Array.isArray(areas) || areas.filter(area => area.required).length !== 1 ||
        !areas.some(area => area.required && area.name === 'default'))) throw new HttpError(409, 'unsupported_print_areas')
      await checked(db.rpc('enable_catalog_provider_mapping', {
        _actor: actor, _mapping: mappingId, _asset: assetId, _countries: [...new Set(countries)],
      }))
      return { enabled: true }
    },
    async publicationStatus({ variantId }) {
      await checked(db.rpc('link_studio_print_master',{ _variant:variantId }))
      return checked(db.rpc('fine_art_variant_problems',{ _variant:variantId }))
    },
    async transitionPublication({ productId, variantId, action }) {
      if(action==='publish' && variantId && (await inactiveVariants(productId,[variantId])).has(variantId))
        throw new HttpError(409,'studio_artwork_print_required')
      await checked(db.rpc('transition_fine_art_product',{ _actor:actor,_product:productId,_action:action,_variant:variantId || null }))
      return { saved:true }
    },
    async removeCommercialImage({ variantId, assetId }) {
      await checked(db.rpc('remove_commercial_gallery_image',{ _actor:actor,_variant:variantId,_asset:assetId }))
      return { saved:true }
    },
    async selectCommercialPrimary({ variantId, assetId }) {
      await checked(db.rpc('select_commercial_primary',{ _actor:actor,_variant:variantId,_asset:assetId }))
      return { saved:true }
    },
    async setLegacyReplacement({ variantId, printId }) {
      const { variant } = await writableVariant(db,variantId)
      if (printId) {
        const print = await checked(db.from('artwork_prints').select('artwork_id,edition_type').eq('id',printId).maybeSingle(),'print_not_found')
        if (print.edition_type !== 'OPEN') throw new HttpError(409,'legacy_replacement_requires_open_edition')
        await checked(db.from('artwork_products').select('artwork_id').eq('product_id',variant.product_id)
          .eq('artwork_id',print.artwork_id).eq('is_primary',true).maybeSingle(),'artwork_not_linked')
      }
      await checked(db.from('product_variants').update({ replaces_print_id:printId }).eq('id',variantId))
      await audit('map_legacy_print',variantId)
      return { saved:true }
    },
    async setProductionAsset({ variantId, assetId }) {
      const { variant } = await writableVariant(db,variantId)
      const asset = await checked(db.from('art_assets').select('id,artwork_id').eq('id',assetId).maybeSingle(),'asset_missing')
      await checked(db.from('artwork_products').select('artwork_id').eq('product_id',variant.product_id)
        .eq('artwork_id',asset.artwork_id).eq('is_primary',true).maybeSingle(),'artwork_not_linked')
      await checked(db.from('product_variant_assets').upsert({ variant_id:variantId,asset_id:assetId,role:'production' }))
      await audit('assign_production_asset',variantId)
      return { saved:true }
    },
    async reviewProduct({ productId }) {
      await checked(db.rpc('review_catalog_product', { _actor: actor, _product: productId }))
      return { saved: true }
    },
    async addBookDraft(input) {
      const row = await checked(db.from('price_books').insert(input).select('id').single())
      await audit('create_book_draft', row.id)
      return row
    },
    async approvePrice({ entryId }) {
      await checked(db.rpc('approve_catalog_price', { _actor: actor, _entry: entryId }))
      return { approved: true }
    },
    async activateBook({ bookId }) {
      await checked(db.rpc('activate_catalog_price_book', { _actor: actor, _book: bookId }))
      return { activated: true }
    },
    async resolvePrice({ variantId, country, currency, channel, segment }) {
      const [variant, entries, books] = await Promise.all([
        checked(db.from('product_variants').select('id,status,allowed_countries,products(status)').eq('id', variantId).maybeSingle(), 'variant_missing'),
        checked(db.from('price_book_entries').select('*').eq('product_variant_id', variantId).eq('status','active')),
        checked(db.from('price_books').select('*').eq('status','active').eq('currency', currency)),
      ])
      if (variant.products.status !== 'published') return { available: false, explanation: 'product_unpublished' }
      return resolvePrice({ variant, entries, books, country, currency, channel, segment })
    },
  }
  return api
}
