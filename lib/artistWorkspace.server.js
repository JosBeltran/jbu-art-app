import {createClient} from '@supabase/supabase-js'
import {bearerToken,HttpError} from './certificates/adminAuth.server.js'

export function workspaceUserClient(token) {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if(!url || !key)throw new HttpError(503,'auth_unavailable')
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`}}})
}
export async function workspaceRead(query,missing=null) {
  const {data,error}=await query
  if(error)throw new HttpError(503,'workspace_unavailable')
  if(missing && !data)throw new HttpError(404,missing)
  return data
}
// Reads roles through the caller's authenticated client, never profile/email metadata.
export async function accountAccess(request,{makeUserClient=workspaceUserClient,makeServiceClient}={}) {
  const token=bearerToken(request)
  if(!token)throw new HttpError(401,'unauthorized')
  const client=makeUserClient(token)
  const {data,error}=await client.auth.getUser(token)
  if(error || !data?.user)throw new HttpError(401,'unauthorized')
  const user=data.user
  const roles=await workspaceRead(client.from('user_roles').select('role').eq('user_id',user.id))
  const isAdmin=roles.some(row=>row.role==='admin'),hasArtistRole=roles.some(row=>row.role==='artist')
  let artist=null
  if(hasArtistRole || isAdmin) {
    const db=makeServiceClient ? makeServiceClient() : (await import('./certificates/adminAuth.server.js')).serviceClient()
    artist=await workspaceRead(db.from('artist_profiles').select('profile_id,display_name,is_active,approved_at,slug').eq('profile_id',user.id).maybeSingle())
  }
  return {user,client,isAdmin,isArtist:Boolean(hasArtistRole && artist?.is_active && artist?.approved_at),artist}
}
export async function requireArtistWorkspace(request,options) {
  const access=await accountAccess(request,options)
  if(!access.isAdmin && !access.isArtist)throw new HttpError(403,'artist_access_required')
  return access
}
export async function ownArtwork(db,userId,id) {
  return workspaceRead(db.from('artworks').select('id,artist_profile_id').eq('id',id).eq('artist_profile_id',userId).maybeSingle(),'artwork_missing')
}
export async function ownProduct(db,userId,id) {
  return workspaceRead(db.from('products').select('id,artist_profile_id,status,legacy_source').eq('id',id).eq('artist_profile_id',userId).maybeSingle(),'product_missing')
}
export function workspaceError(error) {
  const status=error instanceof HttpError ? error.status : 503
  return Response.json({error:error instanceof HttpError ? error.code : 'workspace_unavailable'},{status,headers:{'Cache-Control':'private, no-store'}})
}