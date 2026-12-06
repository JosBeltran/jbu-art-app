import { requireCertificateAdmin, serviceClient, HttpError } from '@/lib/certificates/adminAuth.server'
import { normalizeSlug } from '@/lib/artistApplication'

/**
 * Cola de artistas para el Admin.
 *
 * La autorización sale del token de sesión y se comprueba con is_jbu_admin();
 * solo después se escribe con el cliente privilegiado, porque dar el rol de
 * artista requiere escribir en user_roles.
 */

const ACTIONS = new Set(['approve', 'reject', 'grant_month', 'set_exempt', 'revoke_access'])

async function adminCall(request, action) {
  try {
    await requireCertificateAdmin(request)
    const result = await action(serviceClient())
    return result instanceof Response ? result : Response.json(result)
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 503
    const code = error instanceof HttpError ? error.code : 'artist_admin_unavailable'
    console.error('[admin/artists] request failed', { status, code, reason: error?.code || error?.message })
    return Response.json({ error: code }, { status })
  }
}

export function GET(request) {
  return adminCall(request, async (db) => {
    const [applications, profiles] = await Promise.all([
      db.from('artist_applications')
        .select('id, user_id, display_name, slug, statement_es, portfolio_url, contact_email, status, review_note, reviewed_at, created_at')
        .order('created_at', { ascending: false })
        .limit(200),
      db.from('artist_profiles')
        .select('profile_id, display_name, slug, is_active, about_enabled, approved_at'),
    ])
    if (applications.error) throw applications.error
    return {
      applications: applications.data || [],
      profiles: profiles.data || [],
      commerce: [],
    }
  })
}

export async function POST(request) {
  const body = await request.json().catch(() => null)
  const id = String(body?.id ?? '')
  const action = String(body?.action ?? '')
  if (!id || !ACTIONS.has(action)) return Response.json({ error: 'invalid_request' }, { status: 400 })

  return adminCall(request, async (db) => {
    const { data: application, error: readError } = await db
      .from('artist_applications')
      .select('id, user_id, display_name, slug, status')
      .eq('id', id)
      .maybeSingle()
    if (readError) throw readError
    if (!application) throw new HttpError(404, 'application_not_found')

    if (action === 'approve') return await approve(db, application)
    if (action === 'reject') return await reject(db, application, body)
    return await manage(db, application, action, body)
  })
}

/** Alta: perfil activo, rol separado y fila de comercio sin mes pagado. */
async function approve(db, application) {
  const { user_id: userId, display_name: displayName, slug } = application

  const { data: taken } = await db.from('artist_profiles')
    .select('profile_id').eq('slug', slug).neq('profile_id', userId).maybeSingle()
  if (taken) throw new HttpError(409, 'slug_taken')

  const profile = await db.from('artist_profiles').upsert({
    profile_id: userId,
    display_name: displayName,
    slug,
    is_active: true,
    about_enabled: true,
    approved_at: new Date().toISOString(),
    approved_by: (await db.auth.getUser()).data?.user?.id ?? null,
  }, { onConflict: 'profile_id' }).select('profile_id, slug, is_active').maybeSingle()
  if (profile.error) throw profile.error
  if (!profile.data) throw new HttpError(503, 'profile_not_recorded')

  const role = await db.from('user_roles').upsert(
    { user_id: userId, role: 'artist' },
    { onConflict: 'user_id,role', ignoreDuplicates: true },
  )
  if (role.error) throw role.error

  const commerce = await db.from('artist_commerce').upsert({
    profile_id: userId,
    rent_paid_until: null,
  }, { onConflict: 'profile_id', ignoreDuplicates: true })
  if (commerce.error) throw commerce.error

  const decided = await db.from('artist_applications')
    .update({ status: 'approved', reviewed_at: new Date().toISOString(), review_note: null })
    .eq('id', application.id).eq('status', 'pending')
    .select('status').maybeSingle()
  if (decided.error) throw decided.error
  if (!decided.data) throw new HttpError(409, 'application_changed')

  return { ok: true, state: 'approved', slug }
}

async function reject(db, application, body) {
  const note = String(body?.review_note ?? '').trim().slice(0, 2000) || null
  const decided = await db.from('artist_applications')
    .update({ status: 'rejected', reviewed_at: new Date().toISOString(), review_note: note })
    .eq('id', application.id).eq('status', 'pending')
    .select('status').maybeSingle()
  if (decided.error) throw decided.error
  if (!decided.data) throw new HttpError(409, 'application_changed')
  return { ok: true, state: 'rejected' }
}

/** Mes pagado, exención de renta o suspensión de la visibilidad. */
async function manage(db, application, action, body) {
  const userId = application.user_id

  if (action === 'grant_month') {
    const { data: row, error } = await db.from('artist_commerce')
      .select('rent_paid_until').eq('profile_id', userId).maybeSingle()
    if (error) throw error
    const base = row?.rent_paid_until && new Date(row.rent_paid_until) > new Date()
      ? new Date(row.rent_paid_until)
      : new Date()
    const until = new Date(base.getTime())
    until.setUTCMonth(until.getUTCMonth() + 1)
    const saved = await db.from('artist_commerce')
      .update({ rent_paid_until: until.toISOString(), updated_at: new Date().toISOString() })
      .eq('profile_id', userId).select('rent_paid_until').maybeSingle()
    if (saved.error) throw saved.error
    if (!saved.data) throw new HttpError(503, 'commerce_not_recorded')
    return { ok: true, rent_paid_until: saved.data.rent_paid_until }
  }

  if (action === 'set_exempt') {
    const exempt = body?.rent_exempt === true
    const saved = await db.from('artist_commerce')
      .update({ rent_exempt: exempt, updated_at: new Date().toISOString() })
      .eq('profile_id', userId).select('rent_exempt').maybeSingle()
    if (saved.error) throw saved.error
    if (!saved.data) throw new HttpError(503, 'commerce_not_recorded')
    return { ok: true, rent_exempt: saved.data.rent_exempt }
  }

  // Suspender: el artista deja de ser visible sin perder obras ni perfil.
  const saved = await db.from('artist_profiles')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('profile_id', userId).select('profile_id, is_active').maybeSingle()
  if (saved.error) throw saved.error
  if (!saved.data) throw new HttpError(503, 'profile_not_recorded')
  return { ok: true, is_active: saved.data.is_active }
}
