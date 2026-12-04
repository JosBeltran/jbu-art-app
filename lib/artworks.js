import { supabase } from './supabaseClient'
import { publicHistoricalArtworkIds } from './artworkVersionGroups.js'
import { isHomeEligible, isPublicSeriesEligible } from './homeSeries.js'

/** Public discovery shares the same effective Series state as Home. */
/**
 * @param {{ ids?: string[]; series?: string; excludeId?: string; limit?: number; requireShippingCountries?: boolean; artworkType?: string; includeHistorical?: boolean }} [options]
 */
export async function getArtworks({ ids, series, excludeId, limit, requireShippingCountries = false, artworkType, includeHistorical = false } = {}) {
  const query = (from) => {
    let q = supabase.from(from).select('*').in('status', ['AVAILABLE', 'OWNED'])
    if (!includeHistorical && artworkType === 'LIMITED_EDITION') q = q.eq('physical_edition_type', artworkType)
    if (!includeHistorical && artworkType === 'UNIQUE') q = q.eq('physical_edition_type', artworkType)
    if (ids) q = q.in('id', ids)
    if (series) q = q.eq('series', series)
    if (excludeId) q = q.neq('id', excludeId)
    return q.order('created_at', { ascending: false })
  }
  // The discoverable VIEW was created before allowed_shipping_countries existed.
  // Views using SELECT a.* do not automatically expose later-added columns.
  // For destination-aware discovery, read the base table and retain the
  // existing series visibility filtering below. Other callers are unchanged.
  let data, error
  if (includeHistorical) {
    data = []
    const batchSize = 500
    for (let offset = 0; ; offset += batchSize) {
      const result = await query('artworks').order('id').range(offset, offset + batchSize - 1)
      error = result.error
      if (error) break
      const page = result.data || []
      data.push(...page)
      if (page.length < batchSize) break
    }
  } else {
    ({ data, error } = await query(requireShippingCountries ? 'artworks' : 'artworks_discoverable'))
    if (error && !requireShippingCountries) ({ data, error } = await query('artworks'))
  }
  if (error) {
    console.error('Public artwork lookup failed:', error.code)
    return []
  }
  if (!data?.length) return []
  const { data: seriesRows, error: seriesError } = await supabase.from('series')
    .select('id, title, editorial_status, auto_launch, launch_date')
  // Never expose works when the parent state cannot be verified.
  if (seriesError || !seriesRows) {
    console.error('Public Series lookup failed:', seriesError?.code)
    return []
  }
  const now = new Date()
  let visible
  if (includeHistorical) {
    const eligible = data.filter(artwork => isPublicSeriesEligible(artwork, seriesRows, now))
    const historical = publicHistoricalArtworkIds(eligible)
    visible = eligible.filter(artwork =>
      (!artwork.is_historical_version || historical.has(artwork.id)) &&
      (!['UNIQUE', 'LIMITED_EDITION'].includes(artworkType) || artwork.physical_edition_type === artworkType))
  } else {
    visible = data.filter(artwork => isHomeEligible(artwork, seriesRows, now))
  }
  return typeof limit === 'number' ? visible.slice(0, limit) : visible
}

export async function getArtworkBySku(sku, { throwOnError = false } = {}) {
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
  if (data) {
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
