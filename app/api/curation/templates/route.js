import sharp from 'sharp'
import {requireCertificateAdmin,serviceClient,HttpError} from '@/lib/certificates/adminAuth.server'
import {validComposition} from '@/lib/curation/template'
import {loadSpace} from '@/lib/curation/loadSpace.server'
import {isCommerceId} from '@/lib/productCatalog/commerce'
const headers={'Cache-Control':'private, no-store'}
function fail(error) {
  console.error('[curation templates]',error?.code || error?.message)
  if(['42P01','PGRST205'].includes(error?.code) && String(error.message).includes('curation_templates'))
    return Response.json({error:'template_schema_missing'},{status:503,headers})
  return Response.json({error:error instanceof HttpError?error.code:'template_unavailable'},{status:error instanceof HttpError?error.status:503,headers})}
export async function GET(request) {
  try {
    const {user}=await requireCertificateAdmin(request),db=serviceClient()
    const {data,error}=await db.from('curation_templates').select('id,name,source_space_id,published').eq('created_by',user.id).order('created_at',{ascending:false}).limit(100)
    if(error)throw error
    return Response.json({templates:data},{headers})
  }catch(error){return fail(error)}
}
export async function POST(request) {
  try {
    const {user}=await requireCertificateAdmin(request),db=serviceClient()
    if(Number(request.headers.get('content-length'))>1000000)throw new HttpError(413,'too_large')
    const text=await request.text()
    if(text.length>1000000)throw new HttpError(413,'too_large')
    const input=JSON.parse(text)
    if(!isCommerceId(input.spaceId) || typeof input.preview!=='string' || input.preview.length>900000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(input.preview))throw new HttpError(422,'invalid_preview')
    const {data:space,error}=await db.from('saved_curated_spaces').select('id,name,composition,photo_data').eq('id',input.spaceId).eq('owner_id',user.id).maybeSingle()
    if(error)throw error
    if(!space)throw new HttpError(404,'not_found')
    if(!validComposition(space.composition))throw new HttpError(422,'invalid_composition')
    const bundle=await loadSpace(db,space)
    if(space.composition.items.some(item=>!bundle.variants.some(row=>row.id===item.variantId) || !bundle.artworks.some(row=>row.id===item.artworkId)) || !bundle.artworks.some(row=>row.id===space.composition.sourceArtworkId))throw new HttpError(422,'unavailable_print')
    if(space.photo_data && input.confirmPublicPhoto!==true)throw new HttpError(422,'confirm_public_photo')
    const bytes=Buffer.from(input.preview.split(',')[1],'base64')
    const meta=await sharp(bytes,{limitInputPixels:1200*630}).metadata()
    if(meta.width!==1200 || meta.height!==630 || meta.format!=='jpeg')throw new HttpError(422,'invalid_preview')
    let previewData
    for(const quality of [92,85,75]) {
      const sanitized=await sharp(bytes).jpeg({quality}).toBuffer()
      previewData='data:image/jpeg;base64,'+sanitized.toString('base64')
      if(previewData.length<=900000)break
    }
    if(previewData.length>900000)throw new HttpError(413,'preview_too_large')
    const payload={source_space_id:space.id,name:space.name,composition:space.composition,
      photo_data:space.photo_data,preview_data:previewData,published:true}
    let query
    if(input.replaceTemplateId!==undefined) {
      if(!isCommerceId(input.replaceTemplateId))throw new HttpError(404,'not_found')
      query=db.from('curation_templates').update(payload)
        .eq('id',input.replaceTemplateId).eq('created_by',user.id)
    } else {
      query=db.from('curation_templates').insert({...payload,created_by:user.id})
    }
    const {data,error:insertError}=await query.select('id').maybeSingle()
    if(insertError)throw insertError
    if(!data)throw new HttpError(404,'not_found')
    return Response.json({id:data.id},{status:201,headers})
  }catch(error){return fail(error)}
}
