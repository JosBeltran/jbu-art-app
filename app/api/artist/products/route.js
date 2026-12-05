import {z} from 'zod'
import {requireArtistWorkspace,workspaceRead,workspaceError} from '@/lib/artistWorkspace.server'
import {HttpError,serviceClient} from '@/lib/certificates/adminAuth.server'
const fields='id,sku,title_es,title_en,description_es,description_en,status,family_code,legacy_source'
const edit=z.object({id:z.string().uuid(),title_es:z.string().trim().min(1).max(240),title_en:z.string().trim().max(240),description_es:z.string().trim().max(4000),description_en:z.string().trim().max(4000)}).strict()
export async function GET(request){
  try{
    const {user}=await requireArtistWorkspace(request),params=new URL(request.url).searchParams,offset=Number(params.get('offset') || 0)
    if(!Number.isSafeInteger(offset) || offset<0 || offset>100000)throw new HttpError(400,'invalid_page')
    let query=serviceClient().from('products').select(fields).eq('artist_profile_id',user.id)
    if(params.get('id'))query=query.eq('id',params.get('id'))
    const rows=await workspaceRead(query.order('created_at',{ascending:false}).order('id').range(offset,offset+24))
    return Response.json({rows,nextOffset:rows.length===25 ? offset+25 : null},{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}
export async function POST(request){
  try{
    const {user,client}=await requireArtistWorkspace(request),body=edit.safeParse(await request.json().catch(()=>null))
    if(!body.success)throw new HttpError(400,'invalid_product')
    const {id,...updates}=body.data
    const row=await workspaceRead(client.from('products').update(updates).eq('id',id).eq('artist_profile_id',user.id).eq('status','draft').is('legacy_source',null).select(fields).maybeSingle(),'editable_product_missing')
    const confirmed=await workspaceRead(client.from('products').select(fields).eq('id',row.id).eq('artist_profile_id',user.id).single(),'product_missing')
    return Response.json({row:confirmed},{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}