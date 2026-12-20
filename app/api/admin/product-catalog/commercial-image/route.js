import { revalidateTag } from 'next/cache'
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'
import { requireCertificateAdmin, serviceClient, HttpError } from '@/lib/certificates/adminAuth.server'
import { isCommerceId } from '@/lib/productCatalog/commerce'

const maxBytes = 4 * 1024 * 1024

export async function POST(request) {
  try {
    const { user } = await requireCertificateAdmin(request)
    if (Number(request.headers.get('content-length')) > maxBytes + 16384) throw new HttpError(413,'gallery_image_too_large')
    const form = await request.formData()
    const variant = form.get('variantId')
    const action=form.get('action') || 'add'
    const asset=form.get('asset') || null
    if(!isCommerceId(variant) || !['add','replace','reset','primary','remove','up','down'].includes(action) ||
       (!['add','reset'].includes(action) && !isCommerceId(asset))) throw new HttpError(400,'invalid_commercial_image')
    const db=serviceClient()
    const storage=db.storage.from('artworks')
    const uploaded=[]
    async function save(data){
      const {data:result,error}=await db.rpc('edit_variant_gallery',{
        _actor:user.id,_variant:variant,_action:action,_data:{...data,asset},
      })
      if(error){
        // Transport errors can arrive after commit. Only remove known rejected uploads.
        if(uploaded.length && ['P0001','P0002','23503','23505','23514'].includes(error.code))
          await storage.remove(uploaded).catch(()=>{})
        throw new HttpError(409,['provider_mismatch','dynamic_unavailable','configuration_changed'].includes(error.message)
          ? error.message : 'commercial_image_save_unavailable')
      }
      revalidateTag('commercial-variant-'+variant,{expire:0})
      revalidateTag('commercial-art-'+result.artwork,{expire:0})
      return Response.json({id:result.id})
    }
    if(!['add','replace'].includes(action))return await save({})
    const file = form.get('file')
    const altEs = String(form.get('altEs') || '').trim()
    const altEn = String(form.get('altEn') || '').trim()
    const source = form.get('source')
    if (!isCommerceId(variant) || !(file instanceof File) || file.size > maxBytes ||
      !altEs || !altEn || altEs.length > 240 || altEn.length > 240 || !['admin','jbu','gelato','prodigi','other'].includes(source) ||
      form.get('confirmed') !== 'on') throw new HttpError(400,'invalid_commercial_image')
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 32_000_000 })
    const metadata = await image.metadata().catch(() => null)
    if (!metadata || !['jpeg','png','webp'].includes(metadata.format) || (metadata.pages ?? 1) !== 1)
      throw new HttpError(400,'invalid_commercial_image')
    const base='commercial-prints/'+variant+'/'+randomUUID()
    const urls={}
    try {
      for(const [name,size] of [['url',1800],['card',800],['thumb',240]]){
        const path=base+'-'+name+'.webp'
        const bytes=await image.clone().rotate().resize({width:size,height:size,fit:'inside',withoutEnlargement:true}).webp({quality:86}).toBuffer()
        const {error}=await storage.upload(path,bytes,{contentType:'image/webp',cacheControl:'31536000'})
        if(error)throw error
        uploaded.push(path)
        urls[name]=storage.getPublicUrl(path).data.publicUrl
      }
    }catch(error){
      if(uploaded.length)await storage.remove(uploaded).catch(()=>{})
      throw error
    }
    return await save({...urls,origin:source,altEs,altEn,authorized:true,primary:form.get('primary')==='on'})
  } catch (error) {
    return Response.json({ error:error instanceof HttpError ? error.code : 'commercial_image_save_unavailable' },
      { status:error instanceof HttpError ? error.status : 503 })
  }
}
