import { invalidatePrintDetail } from '@/lib/printDetailCache.server'
import { artworkVersionDatabaseError } from '@/lib/artworkVersionErrors'
import { requireCertificateAdmin, serviceClient, HttpError } from '@/lib/certificates/adminAuth.server'

const fields = 'id,title,title_en,sku,primary_image_url,version_parent_id,version_kind,is_historical_version,version_published_at,created_at,status,availability_status,artist_profile_id'

export async function GET(request) {
  try {
    await requireCertificateAdmin(request)
    const db = serviceClient()
    const artworks = []
    let canOrder = true
    for (let start = 0; ; start += 200) {
      const page = columns => db.from('artworks').select(columns).order('id').range(start, start + 199)
      let result = await page(canOrder ? fields + ',version_display_order' : fields)
      if (start === 0 && ['42703', 'PGRST204'].includes(result.error?.code)) {
        canOrder = false
        result = await page(fields)
      }
      if (result.error) throw result.error
      artworks.push(...result.data)
      if (result.data.length < 200) break
    }
    return Response.json({ artworks, canOrder }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.code }, { status: error.status })
    console.error('[artwork version workbench]', error?.code)
    return Response.json({ error: 'versions_unavailable' }, { status: 503 })
  }
}

export async function PATCH(request) {
  try {
    const { user } = await requireCertificateAdmin(request)
    const body = await request.json().catch(() => null)
    const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
    if (!body || !uuid.test(body.id || '') || !['state','branch','family'].includes(body.mode)
      || (body.target !== null && !uuid.test(body.target || ''))
      || (body.before !== null && !uuid.test(body.before || ''))
      || !Array.isArray(body.expected) || !body.expected.length || body.expected.length > 2000
      || body.samePhysicalPiece !== true) throw new HttpError(400, 'invalid_version')
    const { data, error } = await serviceClient().rpc('organize_artwork_versions', {
      _id: body.id, _target: body.target, _mode: body.mode, _before: body.before,
      _expected: body.expected, _actor: user.id,
    })
    if (error) throw error
    invalidatePrintDetail()
    return Response.json({ organization: data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.code }, { status: error.status })
    const { status, code } = artworkVersionDatabaseError(error)
    console.error('[version organization]', error?.code)
    return Response.json({ error: code }, { status })
  }
}
