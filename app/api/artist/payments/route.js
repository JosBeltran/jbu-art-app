import {requireArtistWorkspace,workspaceRead,workspaceError} from '@/lib/artistWorkspace.server'
import {serviceClient} from '@/lib/certificates/adminAuth.server'
export async function GET(request){
  try{
    const {user}=await requireArtistWorkspace(request)
    const row=await workspaceRead(serviceClient().from('artist_commerce')
      .select('stripe_account_status,charges_enabled,payouts_enabled,details_submitted,rent_exempt,rent_paid_until,rent_amount_minor,rent_currency')
      .eq('profile_id',user.id).maybeSingle())
    return Response.json({row,connectAvailable:false,rentPaymentsAvailable:false},{headers:{'Cache-Control':'private, no-store'}})
  }catch(error){return workspaceError(error)}
}