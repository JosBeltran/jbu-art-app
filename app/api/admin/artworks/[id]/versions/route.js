import { invalidatePrintDetail } from '@/lib/printDetailCache.server'
import { requireCertificateAdmin, serviceClient, HttpError } from '@/lib/certificates/adminAuth.server'
import { artworkVersionDatabaseError } from '@/lib/artworkVersionErrors'

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const FIELDS = 'id,title,sku,primary_image_url,status,physical_edition_type,version_parent_id,version_kind,is_historical_version,version_published_at'

async function handle(request, context, action) {
  try {
    await requireCertificateAdmin(request)
    const { id } = await context.params
    if (!UUID.test(id)) throw new HttpError(400, 'invalid_version')
    const result = await action(serviceClient(), id)
    if (request.method!=='GET') invalidatePrintDetail()
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof HttpError) return Response.json({ error: error.code }, { status: error.status })
    const { status, code } = artworkVersionDatabaseError(error)
    const reference = status === 503 ? crypto.randomUUID() : undefined
    if (reference) {
      console.error('[artwork versions] database error', {
        reference, method: request.method, code: error?.code || 'unknown',
      })
    }
    return Response.json({ error: code, reference }, { status })
  }
}

async function versionChildren(db, id) {
  const query = () => db.from('artworks').select(FIELDS).eq('version_parent_id', id)
  const ordered = await query().order('version_display_order', { nullsFirst: false }).order('created_at').order('id')
  return ['42703', 'PGRST204'].includes(ordered.error?.code) ? query().order('created_at').order('id') : ordered
}

export function GET(request, context) {
  return handle(request, context, async (db, id) => {
    const { data: artwork, error } = await db.from('artworks').select(FIELDS).eq('id', id).maybeSingle()
    if (error) throw error
    if (!artwork) throw new HttpError(404, 'artwork_not_found')
    const [children, events, parent, stage, detach] = await Promise.all([
      versionChildren(db, id),
      db.from('provenance_events').select('id,title,event_date').eq('artwork_id', id).order('created_at', { ascending: false }),
      artwork.version_parent_id
        ? db.from('artworks').select('id,title').eq('id', artwork.version_parent_id).maybeSingle()
        : { data: null },
      artwork.version_parent_id
        ? db.from('provenance_events').select('metadata').eq('artwork_id', id).eq('dedupe_key', 'ARTWORK_VERSION:' + id).maybeSingle()
        : { data: null },
      artwork.version_kind === 'SUCCESSOR' && !artwork.version_published_at
        ? db.rpc('artwork_successor_detach_blocker', { _artwork: id })
        : { data: 'version_not_detachable' },
    ])
    for (const result of [children, events, parent, stage, detach]) if (result.error) throw result.error
    let linkedEvent = null
    const eventId = stage.data?.metadata?.linked_event_id
    if (eventId && UUID.test(eventId)) {
      const { data, error } = await db.from('provenance_events').select('id,title').eq('id', eventId)
        .eq('artwork_id', artwork.version_parent_id).maybeSingle()
      if (error) throw error
      linkedEvent = data
    }
    return { artwork, children: children.data, events: events.data, parent: parent.data, linkedEvent, detachBlocker: detach.data }
  })
}

export function POST(request, context) {
  return handle(request, context, async (db, id) => {
    const body = await request.json().catch(() => null)
    if (!body || !UUID.test(body.versionId || '') || !['SNAPSHOT', 'SUCCESSOR'].includes(body.kind) ||
      typeof body.title !== 'string' || !body.title.trim() || body.title.length > 200 ||
      (body.note && (typeof body.note !== 'string' || body.note.length > 2000)) ||
      (body.eventId && !UUID.test(body.eventId))) throw new HttpError(400, 'invalid_version')

    if (body.image) {
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') + '/storage/v1/object/public/artworks/artwork-images/'
      if (typeof body.image !== 'string' || !body.image.startsWith(base) ||
        !/^versions\/[\w-]+\.(?:jpe?g|png|webp)$/i.test(body.image.slice(base.length)))
        throw new HttpError(400, 'invalid_version_image')
    }
    const positioned = Object.hasOwn(body, 'beforeVersionId')
    if (positioned && (body.kind !== 'SNAPSHOT' ||
      (body.beforeVersionId !== null && (typeof body.beforeVersionId !== 'string' || !UUID.test(body.beforeVersionId)))))
      throw new HttpError(400, 'invalid_version_order')
    if ((positioned || body.kind === 'SUCCESSOR') && !body.image) throw new HttpError(400, 'version_image_required')
    const args = { _parent: id, _id: body.versionId, _title: body.title.trim(), _image: body.image || null,
      _note: body.note || null, _event: body.eventId || null }
    const { data, error } = positioned
      ? await db.rpc('create_positioned_artwork_snapshot', { ...args, _before: body.beforeVersionId })
      : await db.rpc('create_artwork_version', { ...args, _kind: body.kind })
    if (error) throw error
    return { version: data }
  })
}

export function PATCH(request, context) {
  return handle(request, context, async (db, id) => {
    const body = await request.json().catch(() => null)
    if (body?.action === 'reorder') {
      const valid = ids => Array.isArray(ids) && ids.every(value => typeof value === 'string' && UUID.test(value))
      if (!valid(body.expected) || !valid(body.ordered)) throw new HttpError(400, 'invalid_version_order')
      const { error } = await db.rpc('reorder_artwork_versions', { _root: id, _expected: body.expected, _ordered: body.ordered })
      if (error) throw error
      return { ordered: body.ordered }
    }
    if (body?.action === 'detach') {
      if (typeof body.parentId !== 'string' || !UUID.test(body.parentId))
        throw new HttpError(400, 'invalid_version')
      const { data, error } = await db.rpc('detach_artwork_successor', { _id: id, _parent: body.parentId })
      if (error) throw error
      return { version: data }
    }
    if (body?.action !== undefined || typeof body?.forSale !== 'boolean') throw new HttpError(400, 'invalid_version')
    const { data, error } = await db.rpc('publish_artwork_version', { _id: id, _for_sale: body.forSale })
    if (error) throw error
    return { version: data }
  })
}
