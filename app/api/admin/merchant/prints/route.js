import { errorResponse, requireCertificateAdmin } from '@/lib/certificates/adminAuth.server'
import { marketFor } from '@/lib/merchantMarkets'
import { getMerchantFeedData } from '@/lib/googleMerchant.data'

export const maxDuration=120

export async function GET(request) {
  try {
    await requireCertificateAdmin(request)
    const country=new URL(request.url).searchParams.get('country') || 'MX'
    if(!marketFor(country))return Response.json({error:'unknown_market'},{status:400})
    const { items, excluded, summary } = await getMerchantFeedData(country)
    const originals=excluded.filter(row=>row.kind==='original')
    const eligible=items.filter(item=>item.custom_label_1==='Fine Art Print').length
    return Response.json({ eligible, excluded:excluded.filter(row=>row.kind==='print'), incomplete:false,
      summary, originals, originalCount:items.length-eligible }, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    return errorResponse(error, 'merchant print diagnostics')
  }
}
