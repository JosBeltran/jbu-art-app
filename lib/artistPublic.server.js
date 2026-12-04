/**
 * Artistas públicos: perfil editorial y obras del autor.
 *
 * La visibilidad real la decide la política de artist_profiles (artista
 * aprobado y con el mes pagado en vigor), así que aquí no se vuelve a filtrar
 * por renta: si la fila llega, la plataforma ya la declaró pública.
 */
import { supabase } from './supabaseClient'
import { getArtworks } from './artworks'

/** Perfil público por slug; null si no existe, está oculto o el mes venció. */
export async function loadArtistBySlug(slug) {
  const clean = decodeURIComponent(String(slug || '')).trim().toLowerCase()
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(clean)) return null
  try {
    const { data, error } = await supabase
      .from('artist_profiles')
      .select('*')
      .eq('slug', clean)
      .eq('about_enabled', true)
      .maybeSingle()
    if (error || !data) return null
    return data
  } catch {
    return null
  }
}

/** Autor de una obra, solo si es público; null para el enlace de la ficha. */
export async function loadArtistByProfileId(profileId) {
  if (!profileId) return null
  try {
    const { data, error } = await supabase
      .from('artist_profiles')
      .select('profile_id, display_name, slug, about_enabled')
      .eq('profile_id', profileId)
      .eq('about_enabled', true)
      .maybeSingle()
    if (error || !data) return null
    return data
  } catch {
    return null
  }
}

/** Obras publicables del artista, con la misma elegibilidad de Series que el catálogo. */
export async function loadArtistWorks(profileId, { limit } = {}) {
  if (!profileId) return []
  return getArtworks({ artistProfileId: profileId, limit })
}
