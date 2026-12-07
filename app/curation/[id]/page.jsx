import {notFound} from 'next/navigation'
import {isCommerceId} from '@/lib/productCatalog/commerce'
import {publishedTemplate,templateSpace} from '@/lib/curation/templates.server'
import {templatePath} from '@/lib/curation/template'
import CurationEntry from '../CurationEntry'
const origin='https://www.josuebeltranuresti.com'
export const dynamic='force-dynamic'
export async function generateMetadata({params}) {
  const {id}=await params
  if(!isCommerceId(id))return {title:'Curaduría no disponible',robots:{index:false}}
  const template=await publishedTemplate(id)
  if(!template)return {title:'Curaduría no disponible',robots:{index:false}}
  const path=templatePath(id),image=origin+'/api/curation/templates/'+id+'/image?v='+encodeURIComponent(template.updated_at)
  const title=template.name+' — Curaduría JBU',description='Descubre esta composición de prints y adáptala a tu espacio. Guarda tu propia copia sin cambiar la escena original.'
  return {title,description,alternates:{canonical:path},openGraph:{title,description,type:'website',url:origin+path,images:[{url:image,width:1200,height:630,alt:template.name}]},twitter:{card:'summary_large_image',title,description,images:[image]}}
}
export default async function TemplatePage({params}) {
  const {id}=await params
  if(!isCommerceId(id))notFound()
  const template=await publishedTemplate(id)
  if(!template)notFound()
  const bundle=await templateSpace(template)
  const source=bundle.variants.find(row=>row.id===template.composition.items[0]?.variantId)
  return <CurationEntry template={bundle} contextVariantId={source?.id || null} />
}
