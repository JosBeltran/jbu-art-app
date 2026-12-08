import {serviceClient} from '@/lib/offersAuth'
import {isCommerceId} from '@/lib/productCatalog/commerce'

export async function GET(_request,{params}) {
  try {
    const {id}=await params
    if(!isCommerceId(id))return new Response(null,{status:404})
    const {data,error}=await serviceClient().from('curation_templates').select('preview_data').eq('id',id).eq('published',true).maybeSingle()
    if(error)throw error
    if(!data)return new Response(null,{status:404})
    const original=Buffer.from(data.preview_data.split(',')[1],'base64')
    return new Response(original,{headers:{
      'Content-Type':'image/jpeg','Cache-Control':'public, max-age=60','X-Content-Type-Options':'nosniff',
    }})
  } catch {
    return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})
  }
}
