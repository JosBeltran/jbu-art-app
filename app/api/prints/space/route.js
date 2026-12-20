import {printError} from '@/lib/printRead'
import {createHash} from 'node:crypto'
import {resolveMediaUrl} from '@/lib/artworkMedia'
import {getRequestUser,serviceClient} from '@/lib/offersAuth'
import {cachePrintDetail,cachePrintScenes} from '@/lib/printDetailCache.server'
import {checked} from '@/lib/productCatalog/service'
import {loadFineArtVariants} from '@/lib/productCatalog/commerce.server'
import {loadShippingSettings} from '@/lib/shippingSettings.server'
import {readWallPage} from '@/lib/publicPrintCatalog.server'
import {loadPrintRoomScenes} from '@/lib/productCatalog/roomScene.server'
import {matchingRoomScenes} from '@/lib/productCatalog/roomScene'
import {resolveWallPrintSpecification,wallPrintFields,wallPrintSpecification} from '@/lib/productCatalog/wallPrintChoices'
import {isCommerceId,fineArtCurrencies,marketVariant} from '@/lib/productCatalog/commerce'
import {customerPrintChoices} from '@/lib/productCatalog/customerPrintConfiguration'
import {inquiryArtworkUrl} from '@/lib/inquiry'
import {availablePrintMetadata} from '@/lib/printImageMetadata.server'
import {maxWallItems,originalWallGeometry} from '@/lib/productCatalog/wallSpace'

const loadArtworkPrintFormats=cachePrintDetail('wall-artwork-print-formats',async ids=>{
  const db=serviceClient()
  const rows=await checked(db.from('artwork_prints')
    .select('artwork_id,size,size_code,orientation,border_unit,border_value,image_url,print_gallery_image_id,print_provenance_image_id')
    .in('artwork_id',ids).eq('is_active',true))
  return Object.fromEntries(await Promise.all(ids.map(async id=>{
    const entries=rows.filter(row=>row.artwork_id===id)
    const legacy=entries.filter(row=>!row.orientation)
    const resolved=legacy.length ? await availablePrintMetadata(db,id,legacy) : []
    const formats=[...entries.filter(row=>row.orientation),...resolved]
      .map(({size,size_code,orientation,border_unit,border_value})=>({size,size_code,orientation,border_unit,border_value}))
    return [id,formats]
  })))
})

const readSeries=cachePrintDetail('wall-series-titles',async()=>
  Object.fromEntries((await checked(serviceClient().from('series').select('id,title'))).map(row=>[row.id,row.title])))

const loadSpace=cachePrintScenes('wall-space-v3',async id=>{
  const db=serviceClient()
  const source=await checked(db.from('artworks_discoverable')
    .select('id,title,title_en,series,series_id,dimensions,primary_image_url,is_historical_version,version_kind,version_published_at,version_parent_id')
    .eq('id',id).maybeSingle())
  if(!source) return null
  const [rooms,series]=await Promise.all([
    loadPrintRoomScenes(db,id,[{productFamily:'original'}],null).catch(()=>null),
    source.series_id ? checked(db.from('series').select('title').eq('id',source.series_id).maybeSingle()) : null,
  ])
  const originalGeometry=!source.is_historical_version &&
    (source.version_kind!=='SUCCESSOR' || source.version_published_at) && originalWallGeometry(source.dimensions)
  return {
    original:originalGeometry && source.primary_image_url ? {title:source.title,titleEn:source.title_en,
      artworkId:id,image:resolveMediaUrl(source.primary_image_url),geometry:originalGeometry} : null,
    scenes:rooms ? matchingRoomScenes(rooms.scenes,{artworkId:id,productFamily:'original'}) : [],
    sourceSeries:series?.title || source.series,
    sourceSeriesId:source.series_id,
    root:source.version_parent_id || id,
  }
})

const loadReferenceScenes=cachePrintScenes('wall-reference-scenes',async (id,productIds)=>{
  const {scenes}=await loadPrintRoomScenes(serviceClient(),id,productIds.map(productId=>({productId})),null)
  return scenes
})

const sceneProductIds=cachePrintDetail('wall-scene-product-ids',async id=>{
  const db=serviceClient()
  const visible=await checked(db.from('artworks_discoverable').select('id').eq('id',id).maybeSingle())
  if(!visible)return null
  const rows=await checked(db.from('artwork_products').select('product_id,products!inner(status)')
    .eq('artwork_id',id).eq('is_primary',true).eq('products.status','published'))
  return [...new Set(rows.map(row=>row.product_id))].sort()
})

export async function GET(request) {
  const started=performance.now()
  const {searchParams}=new URL(request.url)
  const id=searchParams.get('artwork')
  const country=searchParams.get('country')
  const currency=searchParams.get('currency')
  const referenceId=searchParams.get('reference') || id
  const offset=Number(searchParams.get('offset') || 0)
  if((id!==null && !isCommerceId(id)) || (referenceId!==null && !isCommerceId(referenceId)) || !/^[A-Z]{2}$/.test(country || '') ||
    !fineArtCurrencies.includes(currency) || !Number.isSafeInteger(offset) || offset<0)
    return Response.json({error:'invalid_search'},{status:400})
  try {
    if(searchParams.get('scope')==='source') {
      const data=id ? await loadSpace(id) : {scenes:await loadReferenceScenes(null,[])}
      return data ? Response.json(data) : Response.json({error:'artwork_unavailable'},{status:404})
    }
    if(searchParams.get('scope')==='scenes') {
      if(!referenceId)return Response.json({error:'invalid_search'},{status:400})
      const products=await sceneProductIds(referenceId)
      const referenceScenes=products ? await loadReferenceScenes(referenceId,products) : []
      return Response.json({referenceScenes})
    }
    if(searchParams.get('scope')==='formats') {
      const ids=[...new Set(searchParams.getAll('item'))].sort()
      if(!ids.length || ids.length>maxWallItems || !ids.every(isCommerceId))
        return Response.json({error:'invalid_search'},{status:400})
      const publicRows=await checked(serviceClient().from('artworks_discoverable').select('id').in('id',ids))
      const visibleIds=publicRows.map(row=>row.id).sort()
      return Response.json({artworkPrintFormats:visibleIds.length ? await loadArtworkPrintFormats(visibleIds) : {}})
    }
    if(offset>1000000)return Response.json({error:'invalid_search'},{status:400})
    const filters=Object.fromEntries(wallPrintFields.flatMap(field=>{
      const value=searchParams.get(field)
      return value ? [[field,value.slice(0,512)]] : []
    }))
    if(filters.frame && filters.frame!=='unframed'){
      try{
        filters.frame=JSON.parse(filters.frame)
        if(!Array.isArray(filters.frame) || filters.frame.length!==4)throw new Error()
      }catch{return Response.json({error:'invalid_search'},{status:400})}
    }
    const [data,page,series,reference]=await Promise.all([
      id ? loadSpace(id) : {},readWallPage(filters,referenceId,country,currency,offset),readSeries(),
      referenceId && referenceId!==id ? loadSpace(referenceId) : null,
    ])
    if(!data)return Response.json({error:'artwork_unavailable'},{status:404})
    const dataReady=performance.now()
    const {facets,nextOffset}=page
    const related=page.variants.filter(row=>marketVariant(row,country,currency) && row.previewGeometry)
      .map(row=>[{...row,series:series[row.seriesId] || row.series}])
    const products=reference ? await sceneProductIds(referenceId) : null
    const referenceScenes=products ? await loadReferenceScenes(referenceId,products).catch(()=>null) : null
    const lineage=Object.fromEntries(related.map(group=>[group[0].artworkId,group[0].lineage]))
    if(id)lineage[id]=data.root
    if(reference)lineage[referenceId]=reference.root
    return Response.json({...data,related,lineage,referenceScenes,facets,nextOffset},{
      headers:{'Server-Timing':`print_data;dur=${(dataReady-started).toFixed(1)}, print_page;dur=${(performance.now()-dataReady).toFixed(1)}`},
    })
  } catch(error) {
    console.error('[print-space]',JSON.stringify(printError(error)))
    return Response.json({error:'space_unavailable'},{status:503})
  }
}


export async function POST(request) {
  const body=await request.json().catch(()=>null)
  const {country,currency,requests,locale}=body || {}
  if(typeof country!=='string' || !/^[A-Z]{2}$/.test(country) || !fineArtCurrencies.includes(currency) ||
    !Array.isArray(requests) || !requests.length || requests.length>maxWallItems ||
    requests.some(item=>!isCommerceId(item?.variantId) || !isCommerceId(item?.referenceVariantId))) {
    return Response.json({error:'invalid_variant_requests'},{status:400})
  }
  try {
    const db=serviceClient()
    const user=await getRequestUser(request,db)
    if(!user)return Response.json({error:'sign_in_required'},{status:401})
    const shipping=await loadShippingSettings(db)
    const variantIds=[...new Set(requests.flatMap(r=>[r.variantId,r.referenceVariantId]))]
    const selected=await loadFineArtVariants(db,shipping,{variantIds,listing:true})
    const wanted=new Set(requests.map(r=>r.variantId))
    const groups=new Map()
    const artworkIds=[...new Set(selected.filter(row=>wanted.has(row.id)).map(row=>row.artworkId))]
    const options=artworkIds.length ? await loadFineArtVariants(db,shipping,{artworkIds,listing:true}) : []
    for(const row of options){
      if(!row.previewGeometry)continue
      if(!groups.has(row.artworkId))groups.set(row.artworkId,[])
      groups.get(row.artworkId).push(row)
    }
    const byVariant=new Map(selected.filter(row=>row.previewGeometry).map(row=>[row.id,{row,group:groups.get(row.artworkId) || []}]))
    const entries=requests.map(({variantId,referenceVariantId})=>({
      piece:byVariant.get(variantId),reference:byVariant.get(referenceVariantId)?.row,
    }))
    const ids=[...new Set(entries.map(({piece})=>piece?.row.artworkId).filter(Boolean))].sort()
    const artworkPrintFormats=ids.length ? await loadArtworkPrintFormats(ids) : {}
    const records=new Map()
    let skipped=0
    for(const {piece,reference} of entries) {
      const target=wallPrintSpecification(reference)
      if(!piece || !target || !marketVariant(reference,country,currency) ||
        resolveWallPrintSpecification(piece.group,piece.row,target,reference.previewGeometry,
          artworkPrintFormats[piece.row.artworkId],country,currency).status!=='pending') {
        skipped++
        continue
      }
      const {artworkId,artworkSku,artworkTitle}=piece.row
      const spec=JSON.stringify({country,currency,...target,orientation:customerPrintChoices(piece.row).orientation})
      const hash=createHash('sha256').update(JSON.stringify([user.id,artworkId,spec])).digest('hex')
      const id=[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].join('-')
      const quantity=(records.get(id)?.quantity || 0)+1
      records.set(id,{quantity,row:{id,artwork_id:artworkId,sku:artworkSku,title:artworkTitle,artwork_url:inquiryArtworkUrl(artworkSku),channel:'INTERNAL',
        user_id:user.id,email:user.email || null,locale:String(locale).startsWith('en')?'en':'es',
        message:`Fine Art print variant request · ${quantity} × ${spec}`}})
    }
    if(records.size)await checked(db.from('artwork_inquiries').upsert([...records.values()].map(({row})=>row),
      {onConflict:'id',ignoreDuplicates:true}))
    return Response.json({ok:true,skipped})
  } catch(error) {
    console.error('[print-space requests]',error?.code || error?.message)
    return Response.json({error:'variant_requests_unavailable'},{status:503})
  }
}
