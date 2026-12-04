import { createClient } from '@supabase/supabase-js'
import { validateApplication, applicationState } from '@/lib/artistApplication'

/**
 * Solicitud de alta de artista.
 *
 * Todas las escrituras se hacen con el token del propio visitante: la base de
 * datos (artist_applications) es la que decide quién puede escribir, así que el
 * navegador no puede aprobarse ni escribir a nombre de otro.
 */

function userClient(request) {
  const header = request?.headers?.get?.('authorization') || ''
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !anon) return null
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
}

export async function GET(request) {
  const db = userClient(request)
  if (!db) return Response.json({ error: 'unauthorized' }, { status: 401 })
  const { data, error } = await db
    .from('artist_applications')
    .select('status, slug, display_name, reviewed_at, review_note')
    .maybeSingle()
  if (error) return Response.json({ error: 'application_unavailable' }, { status: 503 })
  return Response.json({ state: applicationState(data), application: data || null })
}

export async function POST(request) {
  const db = userClient(request)
  if (!db) return Response.json({ error: 'unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const { ok, errors, values } = validateApplication(body)
  if (!ok) return Response.json({ error: 'invalid_application', errors }, { status: 400 })

  // Reabrir una solicitud rechazada es un UPDATE sobre la propia fila; una
  // solicitud pendiente o aprobada no se duplica.
  const { data: current } = await db
    .from('artist_applications')
    .select('status')
    .maybeSingle()

  if (current?.status === 'rejected') {
    const { data, error } = await db
      .from('artist_applications')
      .update({ ...values, status: 'pending', reviewed_by: null, reviewed_at: null, review_note: null })
      .eq('status', 'rejected')
      .select('status, slug')
      .maybeSingle()
    if (error) return Response.json({ error: 'application_unavailable' }, { status: 503 })
    if (!data) return Response.json({ error: 'application_changed' }, { status: 409 })
    return Response.json({ state: 'pending', application: data })
  }

  if (current) return Response.json({ state: applicationState(current), application: current })

  const { data, error } = await db
    .from('artist_applications')
    .insert({ ...values, user_id: (await db.auth.getUser()).data?.user?.id })
    .select('status, slug')
    .maybeSingle()

  if (error) {
    if (error.code === '23505') return Response.json({ error: 'slug_taken' }, { status: 409 })
    return Response.json({ error: 'application_unavailable' }, { status: 503 })
  }
  if (!data) return Response.json({ error: 'application_not_recorded' }, { status: 503 })
  return Response.json({ state: 'pending', application: data })
}
