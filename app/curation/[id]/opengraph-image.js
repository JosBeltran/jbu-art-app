import {serviceClient} from '@/lib/offersAuth'
import {isCommerceId} from '@/lib/productCatalog/commerce'
export const size={width:1200,height:630}
export const contentType='image/jpeg'
export const alt='Escena de curaduría JBU'
export const dynamic='force-dynamic'
// A leaf file overrides the inherited homepage opengraph-image.jpg.
export default async function CurationImage({params}) {
  const {id}=await params
  if(!isCommerceId(id))return new Response(null,{status:404})
  const {data,error}=await serviceClient().from('curation_templates').select('preview_data').eq('id',id).eq('published',true).maybeSingle()
  if(error)return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})
  if(!data)return new Response(null,{status:404})
  return new Response(Buffer.from(data.preview_data.split(',')[1],'base64'),{headers:{'Content-Type':contentType,'Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff'}})
}
