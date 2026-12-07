import { matchesDiscoveryBorder } from './printPresentation.js'
export const COVERAGE_BORDERS = [5, 10, 15]
export const COVERAGE_MARKETS = ['MX', 'US']

export function coverageBorderState(records, size, border) {
  const matching = records.filter(row => row.edition_type === 'OPEN' && row.finish === 'FINE_ART' && matchesDiscoveryBorder(row, size, border))
  return matching.some(row => row.is_active && row.orientation && row.preview_is_prepared && row.image_url)
    ? 'active' : matching.length ? 'inactive' : 'missing'
}
export function coverageHasGap({ size, records, status }) {
  return status !== 'active' || COVERAGE_BORDERS.some(border => coverageBorderState(records, size, border) !== 'active')
}
export function coverageStudioUrl(artworkId, country) {
  if (!COVERAGE_MARKETS.includes(country)) throw new Error('invalid_country')
  return '/admin/product-studio?' + new URLSearchParams({ artwork: artworkId, country, provider: 'gelato', preset: 'usual' }).toString()
}
// This is publication evidence, NOT proof that every supplier combination is covered.
export function coverageMarketCounts(links, now = Date.now()) {
  const markets = new Map()
  const current = row => (!row.valid_from || Date.parse(row.valid_from) <= now) && (!row.valid_to || Date.parse(row.valid_to) > now)
  for (const link of links) {
    if (link.products?.status !== 'published') continue
    for (const variant of link.products.product_variants || []) {
      if (variant.status !== 'active') continue
      for (const entry of variant.price_book_entries || []) {
        const book = entry.price_books
        if (entry.status !== 'active' || !current(entry) || !(Number(entry.amount_minor) > 0) ||
          book?.status !== 'active' || !current(book) || book.channel !== 'storefront' || book.segment || !COVERAGE_MARKETS.includes(book.country)) continue
        if (variant.allowed_countries?.length && !variant.allowed_countries.includes(book.country)) continue
        const key = link.artwork_id + ':' + book.country
        if (!markets.has(key)) markets.set(key, new Set())
        markets.get(key).add(variant.id)
      }
    }
  }
  const result = {}
  for (const [key, ids] of markets) {
    const [artworkId, country] = key.split(':')
    ;(result[artworkId] ||= {})[country] = ids.size
  }
  return result
}
export function usualPrintPresentation(item) {
  if (item.provider !== 'gelato') return false
  if (item.catalogId === 'posters') return /^jbu:poster:(200gsm-uncoated|250gsm-uncoated(?:-offwhite-archival)?)$/.test(item.id)
  if (item.family !== 'framed_print') return false
  return Object.entries(item.filters || {}).some(([key, values]) => key.toLowerCase() === 'framematerial' &&
    values.some(value => /^(wood|aluminum|aluminium)(-|$)/i.test(value)))
}
export function coverageNeedsNewSessionConfirmation(sessions, artworkId, country) {
  return sessions.some(row => row.artwork_id === artworkId && row.state !== 'archived' && row.criteria?.countries?.includes(country))
}
