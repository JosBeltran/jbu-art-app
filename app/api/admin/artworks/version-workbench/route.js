import { requireCertificateAdmin, serviceClient, HttpError } from '@/lib/certificates/adminAuth.server'

const fields = 'id,title,title_en,sku,primary_image_url,version_parent_id,version_kind,is_historical_version,version_published_at,created_at'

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
