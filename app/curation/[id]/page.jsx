import {notFound} from 'next/navigation'
import {isCommerceId} from '@/lib/productCatalog/commerce'
import {publishedTemplate,templateSpace} from '@/lib/curation/templates.server'
import {sharedTemplatePath,shareLanguage} from '@/lib/curation/shareMarket'
import {shareDetails} from '@/lib/curation/shareDetails.server'
import CurationEntry from '../CurationEntry'
const origin='https://www.josuebeltranuresti.com'
export const dynamic='force-dynamic'
export async function generateMetadata({params,searchParams}) {
  const {id}=await params
  if(!isCommerceId(id))return {title:'Curaduría no disponible',robots:{index:false}}
  const template=await publishedTemplate(id)
  if(!template)return {title:'Curaduría no disponible',robots:{index:false}}
  const query=await searchParams
  const lang=shareLanguage(query?.lang) || shareLanguage(template.composition.language) || 'es'
  const info=await shareDetails(template.composition,query?.country,lang).catch(()=>null)
  const path=sharedTemplatePath(id,info?.country || query?.country,lang)
  const image=origin+'/api/curation/templates/'+id+'/image?'+new URLSearchParams({
    v:template.updated_at+'-3',lang,...(info?.country ? {country:info.country} : {}),
  })
  const title=template.name+(lang==='en'?' — JBU Curate':' — Curaduría JBU')
  const description=info
    ? [info.destination,info.price && info.price+' '+info.currency,info.shippingLabel].filter(Boolean).join(' · ')
    : lang==='en'?'Explore this fine art print arrangement.':'Descubre esta composición de prints.'
  return {title,description,alternates:{canonical:path},openGraph:{title,description,type:'website',url:origin+path,
    locale:lang==='en'?'en_US':'es_MX',images:[{url:image,type:'image/jpeg',width:1200,height:630,alt:template.name}]},
    twitter:{card:'summary_large_image',title,description,images:[image]}}
}
export default async function TemplatePage({params,searchParams}) {
  const {id}=await params
  if(!isCommerceId(id))notFound()
  const template=await publishedTemplate(id)
  if(!template)notFound()
  const bundle=await templateSpace(template)
  const source=bundle.variants.find(row=>row.id===template.composition.items[0]?.variantId)
  const query=await searchParams
  const info=await shareDetails(template.composition,query?.country,query?.lang).catch(()=>null)
  return <CurationEntry initialDetails={info} initialCountry={query?.country || null} initialLanguage={query?.lang || template.composition.language || null} template={bundle} contextVariantId={source?.id || null} />
}
