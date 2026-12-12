import { isPurchasablePrintVariant } from './catalogPrintAvailability.js'
import { fineArtCurrencies, marketVariant } from './productCatalog/commerce.js'

// Consume only the existing public_artwork_versions projection. Never traverse
// raw artworks or infer versions from products/collection membership here.
export function relatedPublicArtworkVersions(artwork) {
  const seen = new Set([artwork.id])
  return (artwork.version_family || []).filter(row => {
    if (!row.id || !row.sku || seen.has(row.id) || row.status === 'DRAFT' ||
      (row.version_kind === 'SUCCESSOR' && !row.version_published_at)) return false
    seen.add(row.id)
    return true
  })
}

// Evolución pública: toda la familia en su orden curado, incluida la página actual.
export function publicArtworkEvolution(artwork) {
  const others = relatedPublicArtworkVersions(artwork)
  if (!others.length) return []
  const ids = new Set(others.map(row => row.id))
  const family = (artwork.version_family || []).filter(row => row.id === artwork.id || ids.has(row.id))
  const seen = new Set()
  const rows = family.filter(row => !seen.has(row.id) && seen.add(row.id))
  if (!seen.has(artwork.id)) rows.push(artwork)
  // El proceso se lee de izquierda a derecha y termina en la obra final.
  return [...rows.filter(row => row.is_historical_version), ...rows.filter(row => !row.is_historical_version)]
}

export function legacyArtworkPrintCountries(artwork) {
  if (!artwork.allows_prints) return []
  const variants=artwork.artwork_prints || []
  const active=variants.filter(isPurchasablePrintVariant).flatMap(row=>row.effective_shipping_countries || [])
  const limited=['LIMITED','LIMITADA'].includes(String(artwork.print_type || '').toUpperCase())
  const legacy=!variants.length && !artwork.has_managed_prints && Number(artwork.print_price_mxn)>0 &&
    (!limited || Number(artwork.prints_sold || 0)<Number(artwork.print_edition_size || 0))
  return [...new Set([...active,...(legacy ? artwork.effective_shipping_countries || [] : [])])]
}

export function commercialArtworkPrintCountries(variants) {
  return [...new Set(variants.flatMap(row=>row.countries.filter(country=>
    fineArtCurrencies.some(currency=>marketVariant(row,country,currency)))))]
}

// Studio publishes prints independently of the original artwork's version tree.
// Only the legacy fallback needs a visible non-historical artwork.
export async function resolvePrintPageCatalog(artwork, readListed, readVersions) {
  const catalog = await readListed(artwork.id)
  const variants = catalog.variants.filter(row => row.artworkId === artwork.id)
  if (!variants.length && artwork.is_historical_version) {
    const versions = await readVersions(artwork.id)
    if (!versions.some(row => !row.is_historical_version)) return null
  }
  return { ...catalog, variants }
}
