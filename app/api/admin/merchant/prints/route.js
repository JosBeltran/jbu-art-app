import { errorResponse, requireCertificateAdmin } from '@/lib/certificates/adminAuth.server'
import { getMerchantPrintFeedData } from '@/lib/googleMerchant.data'

export async function GET(request) {
  try {
    await requireCertificateAdmin(request)
    const { items, excluded, incomplete } = await getMerchantPrintFeedData()
    return Response.json({ eligible: items.length, excluded, incomplete }, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    return errorResponse(error, 'merchant print diagnostics')
  }
}
