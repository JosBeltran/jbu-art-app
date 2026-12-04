/**
 * Solicitud de alta de artista — validación pura, sin rutas ni base de datos.
 *
 * El servidor normaliza el slug antes de escribir y la base de datos pone el
 * resto de las reglas (una fila por usuario, slug único, estado pendiente).
 * Aquí solo se decide si un borrador merece intentarse.
 */

/** Normaliza a slug de URL: sin acentos, sin espacios, solo a-z 0-9 y guiones. */
export function normalizeSlug(raw) {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Valida el borrador de solicitud.
 * @returns {{ ok: boolean, errors: Record<string, string>, values: object }}
 */
export function validateApplication(draft) {
  const errors = {}
  const name = String(draft?.display_name ?? '').trim()
  // Un slug vacío se deriva del nombre; || y no ?? para que el campo en blanco
  // del formulario caiga al nombre y no se quede en una cadena vacía.
  const slug = normalizeSlug(draft?.slug || draft?.display_name || '')
  const statement = String(draft?.statement_es ?? '').trim()
  const portfolio = String(draft?.portfolio_url ?? '').trim()
  const email = String(draft?.contact_email ?? '').trim()

  if (name.length < 2 || name.length > 120) errors.display_name = 'invalid_name'
  if (slug.length < 2 || slug.length > 60) errors.slug = 'invalid_slug'
  if (statement.length > 4000) errors.statement_es = 'too_long'
  if (portfolio && !isHttpUrl(portfolio)) errors.portfolio_url = 'invalid_url'
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.contact_email = 'invalid_email'

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    values: {
      display_name: name,
      slug,
      statement_es: statement || null,
      portfolio_url: portfolio || null,
      contact_email: email || null,
    },
  }
}

function isHttpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/** Estado legible de la solicitud para la interfaz del artista. */
export function applicationState(row) {
  if (!row) return 'none'
  if (row.status === 'approved') return 'approved'
  if (row.status === 'rejected') return 'rejected'
  return 'pending'
}
