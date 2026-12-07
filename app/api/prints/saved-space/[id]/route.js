import {getRequestUser,serviceClient} from '@/lib/offersAuth'
import {loadSpace} from '@/lib/curation/loadSpace.server'
import {isCommerceId} from '@/lib/productCatalog/commerce'
const headers={'Cache-Control':'private, no-store'}
export async function GET(request,{params}) {
  try {
    const {id}=await params
    if(!isCommerceId(id))return Response.json({error:'not_found'},{status:404,headers})
    const db=serviceClient(),user=await getRequestUser(request,db)
    if(!user)return Response.json({error:'sign_in_required'},{status:401,headers})
    const {data,error}=await db.from('saved_curated_spaces').select('id,name,composition,photo_data').eq('id',id).eq('owner_id',user.id).maybeSingle()
    if(error)throw error
    if(!data)return Response.json({error:'not_found'},{status:404,headers})
    return Response.json(await loadSpace(db,data,{allowPartial:true}),{headers})
  }catch(error){console.error('[saved curated space]',error?.code || error?.message);return Response.json({error:'space_unavailable'},{status:503,headers})}
}
