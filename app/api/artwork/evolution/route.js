import {supabase} from '@/lib/supabaseClient'
import {isCommerceId,fineArtCurrencies} from '@/lib/productCatalog/commerce'
import {getPrintVersions} from '@/lib/publicPrintDetail.server'
import {evolutionOffers} from '@/lib/publicPrintDiscovery.server'

const fields='id,sku,title,title_en,description,description_en,medium,medium_en,technique_en,dimensions,year,primary_image_url,status,availability_status,series,is_historical_version,version_published_at,physical_edition_type,physical_edition_size,artwork_metrics(impact_score)'
const pending=new Map()
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})

async function detail(id) {
  const {data,error}=await supabase.from('artworks_discoverable').select(fields).eq('id',id).maybeSingle()
  if(error) throw error
  if(!data) return null
  const [media,events]=await Promise.all([
    supabase.from('artwork_images').select('image_url,media_type,is_print_image,display_order').eq('artwork_id',id).order('display_order'),
    supabase.from('artwork_provenance_public').select('event_type,event_date,title,description')
      .eq('artwork_id',id).order('created_at'),
  ])
  if(media.error || events.error) throw media.error || events.error
  return {...data,media:media.data,events:events.data.filter(row=>
    !['PRICE_CHANGED','IMAGE_UPDATED','SEO_UPDATED','ARCHIVED','WITHDRAWN'].includes(row.event_type))}
}

async function offers(id,country,currency){
  const family=await getPrintVersions(id)
  if(family.length<2 || !family.some(row=>row.id===id)) return null
  return evolutionOffers(family.map(row=>row.id),country,currency)
}

export async function GET(request){
  const params=new URL(request.url).searchParams
  const id=params.get('id'),country=params.get('country'),currency=params.get('currency')
  if(!isCommerceId(id) || (country!==null && (!/^[A-Z]{2}$/.test(country) || !fineArtCurrencies.includes(currency)))) return reply(null,400)
  const key=country ? [id,country,currency].join('/') : id
  try{
    if(!pending.has(key)) pending.set(key,(country ? offers(id,country,currency) : detail(id))
      .finally(()=>pending.delete(key)))
    const body=await pending.get(key)
    return reply(body,body ? 200 : 404)
  }catch(error){
    console.error('[evolution]',error.code,error.message)
    return reply(null,503)
  }
}
