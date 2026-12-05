import {accountAccess,workspaceError} from '@/lib/artistWorkspace.server'
export async function GET(request) {
  try {
    const {isAdmin,isArtist}=await accountAccess(request)
    return Response.json({isAdmin,isArtist},{headers:{'Cache-Control':'private, no-store'}})
  } catch(error) {return workspaceError(error)}
}