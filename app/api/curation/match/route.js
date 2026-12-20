import {createHash} from 'node:crypto'
import {serviceClient} from '@/lib/offersAuth'
import {loadShippingSettings} from '@/lib/shippingSettings.server'
import {fineArtPublic,loadFineArtVariants} from '@/lib/productCatalog/commerce.server'
import {fineArtCurrencies,isCommerceId,marketVariant} from '@/lib/productCatalog/commerce'

export async function POST(request){
  const start=performance.now()
  const reply=(value,status=200)=>Response.json(value,{status,headers:{
    'Cache-Control':'private, no-store','Server-Timing':'match;dur='+(performance.now()-start).toFixed(1),
  }})
  if(request.headers.get('origin')!==new URL(request.url).origin ||
    request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply({error:'invalid_origin'},403)
  const length=Number(request.headers.get('content-length'))
  if(!Number.isInteger(length) || length<1 || length>2048)return reply({error:'invalid_length'},413)
  const body=await request.json().catch(()=>null)
  const {source,targets,country,currency}=body || {}
  if(!isCommerceId(source) || !Array.isArray(targets) || !targets.length || targets.length>20 ||
    !targets.every(isCommerceId) || typeof country!=='string' || !/^[A-Z]{2}$/.test(country) ||
    !fineArtCurrencies.includes(currency) || Object.keys(body).length!==4)return reply({error:'invalid_selection'},400)
  try {
    const db=serviceClient()
    const ip=process.env.VERCEL ? request.headers.get('x-vercel-forwarded-for') : null
    const bucket=createHash('sha256').update(ip || 'shared').digest('hex')
    const [{data,error},shipping]=await Promise.all([
      db.rpc('match_curation',{_source:source,_targets:[...new Set(targets)],_country:country,_currency:currency,_bucket:bucket}),
      loadShippingSettings(db),
    ])
    if(error)throw error
    const variantIds=[...new Set(data.map(row=>row.resolved).filter(Boolean))]
    const variants=variantIds.length ? await loadFineArtVariants(db,shipping,{variantIds}) : []
    const byId=new Map(variants.map(v=>[v.id,v]))
    return reply({results:data.map(({artwork,resolved,outcome})=>{
      const variant=byId.get(resolved)
      if(!variant?.previewGeometry || variant.artworkId!==artwork || !marketVariant(variant,country,currency))
        return {artwork,outcome:resolved ? 'unavailable' : outcome}
      return {artwork,outcome,variant:{...fineArtPublic(variant),description:undefined,descriptionEn:undefined,
        gallery:variant.gallery.filter(image=>image.primary).slice(0,1)}}
    })})
  } catch(error){
    if(error.message==='curation_rate_limit')return reply({error:'retry_later'},429)
    if(error.message==='source_unavailable')return reply({error:'source_unavailable'},409)
    console.error('[curation match]',error.code,error.message)
    return reply({error:'match_unavailable'},503)
  }
}
