import {accountAccess,workspaceRead,workspaceError} from '@/lib/artistWorkspace.server'
import {serviceClient} from '@/lib/certificates/adminAuth.server'
export async function GET(request) {
  try {
    const {user}=await accountAccess(request)
    const offset=Number(new URL(request.url).searchParams.get('offset') || 0)
    if(!Number.isSafeInteger(offset) || offset<0 || offset>100000)return Response.json({error:'invalid_page'},{status:400})
    const rows=await workspaceRead(serviceClient().from('artwork_comments')
      .select('id,body,moderation_status,created_at,context_kind,artworks(title,title_en,sku)')
      .eq('author_user_id',user.id).order('created_at',{ascending:false}).order('id').range(offset,offset+24))
    return Response.json({rows,nextOffset:rows.length===25 ? offset+25 : null},{headers:{'Cache-Control':'private, no-store'}})
  } catch(error){return workspaceError(error)}
}