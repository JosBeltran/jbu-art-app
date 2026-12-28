import { supabase } from './supabaseClient'
import { isHomeEligible } from './homeSeries.js'

// Narrow card projection for originals. Ownership is reduced to a boolean before serialization.
const ORIGINAL_CARD_FIELDS = 'id,sku,title,title_en,series,series_id,medium,medium_en,primary_image_url,artwork_kind,created_at,availability_status,ownership_status,status,current_owner_id,is_historical_version,physical_edition_type,physical_edition_size,allowed_shipping_countries,base_price_mxn,calculated_price_mxn'

/** Public discovery shares the same effective Series state as Home. */
/**
 * @param {{ ids?: string[]; series?: string; excludeId?: string; limit?: number; requireShippingCountries?: boolean; artworkType?: string; artistProfileId?: string; originalCards?: boolean; onCatalogSeries?: (rows: any[]) => void }} [options]
 */
export async function getArtworks({ ids, series, excludeId, limit, requireShippingCountries = false, artworkType, artistProfileId, originalCards = false, onCatalogSeries } = {}) {
  const query = (from) => {
    const table = supabase.from(from)
    let q = (originalCards ? table.select(ORIGINAL_CARD_FIELDS) : table.select('*'))
      .in('status', ['AVAILABLE', 'OWNED'])
    if (artworkType === 'LIMITED_EDITION') q = q.eq('physical_edition_type', artworkType)
    if (artworkType === 'UNIQUE') q = q.eq('physical_edition_type', artworkType)
    if (artistProfileId) q = q.eq('artist_profile_id', artistProfileId)
    if (ids) q = q.in('id', ids)
    if (series) q = q.eq('series', series)
    if (excludeId) q = q.neq('id', excludeId)
    q = q.order('created_at', { ascending: false })
    return originalCards ? q.order('id') : q
  }
  // The discoverable VIEW was created before allowed_shipping_countries existed.
  // Views using SELECT a.* do not automatically expose later-added columns.
  // For destination-aware discovery, read the base table and retain the
  // existing series visibility filtering below. Other callers are unchanged.
  let { data, error } = await query(requireShippingCountries ? 'artworks' : 'artworks_discoverable')
  if (error && !requireShippingCountries) ({ data, error } = await query('artworks'))
  if (error) {
    console.error('Public artwork lookup failed:', error.code)
    return []
  }
  if (!data?.length) return []
  const { data: seriesRows, error: seriesError } = await supabase.from('series')
    .select(onCatalogSeries ? '*' : 'id, title, editorial_status, auto_launch, launch_date')
  // Never expose works when the parent state cannot be verified.
  if (seriesError || !seriesRows) {
    console.error('Public Series lookup failed:', seriesError?.code)
    return []
  }
  onCatalogSeries?.(seriesRows)
  const visible = data.filter((artwork) => isHomeEligible(artwork, seriesRows))
  return typeof limit === 'number' ? visible.slice(0, limit) : visible
}

export async function getArtworkBySku(sku, { throwOnError = false, includeProvenance = true } = {}) {
  const { data, error } = await supabase
    .from('artworks')
    .select(`
      *,
      artwork_metrics (*),
      artwork_prints (*)
    `)
    .eq('sku', sku)
    .maybeSingle()

  if (error) {
    if (throwOnError) throw error
    console.error(`❌ Error obteniendo la obra ${sku}:`, error.message)
    return null
  }

  // Procedencia pública (vista sin datos privados). Si la vista aún no existe, queda vacía.
  if (data && includeProvenance) {
    try {
      const { data: prov } = await supabase
        .from('artwork_provenance_public')
        .select('*')
        .eq('artwork_id', data.id)
        .order('created_at', { ascending: true })

      const events = prov || []
      if (events.length) {
        const { data: visualHistory } = await supabase
          .from('provenance_event_images_public')
          .select('*')
          .eq('artwork_id', data.id)
          .order('display_order', { ascending: true })
          .order('created_at', { ascending: true })

        const byEvent = new Map()
        for (const image of visualHistory || []) {
          if (!byEvent.has(image.provenance_event_id)) byEvent.set(image.provenance_event_id, [])
          byEvent.get(image.provenance_event_id).push(image)
        }

        data.provenance_events = events.map((event) => {
          const images = byEvent.get(event.id) || []
          let primaryImage = event.primary_image_url || null
          // Usar la primera imagen como portada; conservar el arreglo completo.
          if (images.length > 0) primaryImage = images[0].image_url
          return { ...event, images, primary_image_url: primaryImage }
        })
      } else {
        data.provenance_events = []
      }
    } catch {
      data.provenance_events = []
    }
  }

  // Filtrar o preservar solo prints activos si la obra permite impresiones
  if (data && data.artwork_prints) {
    data.artwork_prints = data.artwork_prints.filter((print) => print.is_active)
  }

  return data
}

/**
 * Función auxiliar para obtener únicamente los prints activos de una obra por su ID
 */
export async function getArtworkPrints(artworkId) {
  const { data, error } = await supabase
    .from('artwork_prints')
    .select('*')
    .eq('artwork_id', artworkId)
    .eq('is_active', true)
    .order('price', { ascending: true })

  if (error) {
    console.error(`❌ Error obteniendo prints para obra ${artworkId}:`, error.message)
    return []
  }

  return data || []
}
