import 'server-only'
import { requestMarketCountry } from '@/lib/market.server'
import { loadShippingSettings, withShippingCountries } from '@/lib/shippingSettings.server'
import { itemAvailableInCountry, countryOptionsForItems } from '@/lib/countryAvailability'
import { catalogArtworkType } from '@/lib/catalogUrl'
import { isPhysicalEdition } from '@/lib/physicalEdition'
import { getArtworks } from '@/lib/artworks'
import { supabase } from '@/lib/supabaseClient'
import { serviceClient } from '@/lib/offersAuth'
import { purchasablePrintArtworkIds } from '@/lib/catalogPrintAvailability'
import { fineArtCurrencies, marketVariant } from '@/lib/productCatalog/commerce'
import { loadFineArtVariants } from '@/lib/productCatalog/commerce.server'
import { getPrintMediaMap } from '@/lib/printMedia.server'

/** Shared public catalog data for /catalog and /series/[slug]. */
export async function getCatalogData({ country: requestedCountry = null, printsOnly = false, artworkType = null, includeHistorical = false } = {}) {
  const country = await requestMarketCountry(requestedCountry)
  const db = serviceClient()
  const config = await loadShippingSettings(db).catch(()=>({ globalCountries:[] }))
  const allArtworks = ((await getArtworks({ requireShippingCountries: true, includeHistorical, artworkType: printsOnly ? undefined : catalogArtworkType(artworkType) })) || []).map(a=>withShippingCountries(a,config))
  const artworks = allArtworks
  // Solo textos de nombre para mostrar el filtro en el idioma elegido; no cambia qué obras se ven.
  let seriesNames = []
  try {
    const { data } = await supabase.from('series').select('*')
    seriesNames = data || []
  } catch {
    seriesNames = []
  }

  // A single batched lookup of eligible print variants; never one query per card.
  // On failure, do not expose unverified print availability.
  let printArtworkIds = []
  let countryOptions = countryOptionsForItems(allArtworks,config.globalCountries)
  let printImageMap = {}
  if (artworks.length) {
    try {
      const ids = artworks.map((artwork) => artwork.id)
      const eligibleVariants = []
      for (let i = 0; i < ids.length; i += 200) {
        const group = ids.slice(i, i + 200)
        for (let offset = 0; ; offset += 200) {
          const { data, error } = await db.from('artwork_prints')
            .select('*').in('artwork_id', group).eq('is_active', true)
            .or('is_available.is.null,is_available.eq.true').gt('price', 0)
            .order('id').range(offset, offset + 199)
          if (error) throw error
          eligibleVariants.push(...(data || []))
          if (!data || data.length < 200) break
        }
      }
      countryOptions = countryOptionsForItems([...allArtworks, ...eligibleVariants],config.globalCountries)
      const parents=new Map(artworks.map(a=>[a.id,a]))
      const countryVariants = eligibleVariants.map(v=>withShippingCountries(v,config,parents.get(v.artwork_id))).filter(v => itemAvailableInCountry(v,country))
      printArtworkIds = [...purchasablePrintArtworkIds(artworks, countryVariants, country)]
      const printIds = new Set(printArtworkIds)
      const resolved = await getPrintMediaMap(db, artworks, countryVariants.filter(v => printIds.has(String(v.artwork_id))))
      // Only public URL choices go to client components; never expose raw variant rows.
      printImageMap = Object.fromEntries(artworks.map(a => [a.id, {
        general: resolved[a.id]?.general ?? null,
        startingPriceMxn: resolved[a.id]?.variants?.length
          ? Math.min(...resolved[a.id].variants.map(v => Number(v.price)).filter(v => Number.isFinite(v) && v > 0))
          : null,
      }]))
    } catch (error) {
      console.error('[catalog] Print discovery lookup failed:', error?.code || error?.message)
    }
  }

  const commercialPrintIds = new Set(printArtworkIds)
  const historicalIds = artworks.filter(a => a.is_historical_version && a.allows_prints &&
    !commercialPrintIds.has(String(a.id))).map(a => a.id)
  for (let start = 0; start < historicalIds.length; start += 200) {
    const offers = await loadFineArtVariants(db, config, {
      artworkIds: historicalIds.slice(start, start + 200),
      onPartialError: error => console.error('[catalog] Historical print lookup failed:', error?.code || error?.message),
    }).catch(error => {
      console.error('[catalog] Historical print lookup failed:', error?.code || error?.message)
      return []
    })
    for (const offer of offers) {
      if (!country || fineArtCurrencies.some(currency => marketVariant(offer, country, currency)))
        commercialPrintIds.add(String(offer.artworkId))
    }
  }
  printArtworkIds = [...commercialPrintIds]

  // Filter before result counts and client rendering. In print mode only variant
  // restrictions matter; the physical original's restriction is independent.
  const printIds = new Set(printArtworkIds.map(String))
  const visibleArtworks = artworks.filter(a => printsOnly
    ? printIds.has(String(a.id))
    : a.is_historical_version || itemAvailableInCountry(a, country))
  const editionIds = printsOnly ? [] : visibleArtworks.filter(isPhysicalEdition).map(a => a.id)
  const countsByArtwork = new Map()
  for (let offset = 0; offset < editionIds.length; offset += 200) {
    const { data, error } = await serviceClient().rpc('physical_edition_counts_batch', { _ids: editionIds.slice(offset, offset + 200) })
    if (error) console.error('[catalog] Edition counts unavailable:', error.code)
    for (const counts of data || []) countsByArtwork.set(counts.artwork_id, counts)
  }
  return { artworks: visibleArtworks.map(a => isPhysicalEdition(a)
    ? { ...a, editionCounts: countsByArtwork.get(a.id) || null } : a), seriesNames, printArtworkIds, printImageMap, countryOptions }
}
