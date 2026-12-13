import {matrixResponse} from '@/lib/productCatalog/matrixStorage.server'
import {requireArtistWorkspace,workspaceError} from '@/lib/artistWorkspace.server'
import {HttpError,serviceClient} from '@/lib/certificates/adminAuth.server'
import {artistCatalogCall} from '@/lib/artistCatalog.server'
import {operations} from '@/lib/productCatalog/contracts'
import {ProviderError} from '@/lib/productCatalog/providers'
export const maxDuration=60
export async function POST(request) {
  try {
    const {user}=await requireArtistWorkspace(request)
    const body=await request.json().catch(()=>null)
    if(!body || !Object.hasOwn(operations,body.operation))throw new HttpError(400,'invalid_operation')
    const parsed=operations[body.operation].schema.safeParse(body.input)
    if(!parsed.success)throw new HttpError(400,'invalid_input')
    const result=await artistCatalogCall(serviceClient(),user.id,body.operation,parsed.data)
    if(body.operation==='nativeMatrixSnapshot')return matrixResponse(request,result)
    return Response.json(result,{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){
    if(error instanceof ProviderError)return Response.json({error:error.code},{status:502,headers:{'Cache-Control':'private, no-store'}})
    if(error?.code==='P0001')return Response.json({error:error.message},{status:409,headers:{'Cache-Control':'private, no-store'}})
    return workspaceError(error)
  }
}