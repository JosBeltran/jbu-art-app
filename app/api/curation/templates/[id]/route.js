import {requireCertificateAdmin,serviceClient,HttpError} from '@/lib/certificates/adminAuth.server'
import {isCommerceId} from '@/lib/productCatalog/commerce'
export async function PATCH(request,{params}) {
  const headers={'Cache-Control':'private, no-store'}
  try {
    const {user}=await requireCertificateAdmin(request),{id}=await params
    if(!isCommerceId(id))throw new HttpError(404,'not_found')
    const {data,error}=await serviceClient().from('curation_templates').update({published:false}).eq('id',id).eq('created_by',user.id).select('id').maybeSingle()
    if(error)throw error
    if(!data)throw new HttpError(404,'not_found')
    return Response.json({id:data.id,published:false},{headers})
  }catch(error){return Response.json({error:error instanceof HttpError?error.code:'template_unavailable'},{status:error instanceof HttpError?error.status:503,headers})}
}
