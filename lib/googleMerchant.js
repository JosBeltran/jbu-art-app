/** Proyecta originales y variantes públicas de prints al formato de Google Merchant. */

import { SITE_URL, absoluteUrl } from './seo.js'
import { getArtworkCommercePresentation, getPriceDisplayMode } from './artworkCommerce.js'
import { getAvailability } from './artworkStatus.js'
import { isCommerceId, marketVariant } from './productCatalog/commerce.js'
import { artworkPrintHref } from './printRoutes.js'
import { customerPrintChoices, customerPrintLabel } from './productCatalog/customerPrintConfiguration.js'
import { belongsToSeries, isHomeEligible } from './homeSeries.js'

export const FEED_PATH = '/google-merchant.xml'
export const FEED_URL = absoluteUrl(FEED_PATH)
export const FEED_CURRENCY = 'MXN'
export const FEED_BRAND = 'JBU'
export const FEED_CHANNEL_TITLE = 'JBU — Josué Beltrán Uresti'
export const FEED_CHANNEL_DESCRIPTION = 'Original contemporary artworks and fine art prints by Josué Beltrán Uresti'

// Explicit public projection matching the deployed artwork schema. Optional
// legacy object properties are supported by mappers, not required SQL columns.
export const FEED_ARTWORK_FIELDS =
  'id, sku, status, availability_status, ownership_status, price_display_mode, ' +
  'base_price_mxn, calculated_price_mxn, title, title_en, description, description_en, ' +
  'medium, medium_en, technique_en, dimensions, year, series, series_id, ' +
  'primary_image_url, updated_at'

export const EXCLUSION_REASONS = [
  'DRAFT',
  'HIDDEN',
  'INACTIVE_SERIES',
  'SOLD',
  'PRICE_ON_REQUEST',
  'NO_PRICE',
  'MISSING_IMAGE',
  'NO_PUBLIC_PAGE',
]

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()

/** Escape XML obligatorio: títulos y descripciones pueden llevar &, <, >, comillas, acentos y em dash. */
export function escapeXml(value) {
  return String(value ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** g:id estable: SKU → código de obra → UUID. Nunca un valor aleatorio. */
export function feedItemId(artwork) {
  return clean(artwork?.sku) || clean(artwork?.code) || clean(artwork?.id)
}

/** g:title: inglés si ya existe localización, si no el título original. */
export function feedTitle(artwork) {
  return clean(artwork?.title_en) || clean(artwork?.title)
}

/**
 * g:description: descripción en inglés → descripción original → síntesis de
 * metadatos existentes (título, serie, año, medio, técnica, dimensiones).
 * Nunca inventa información que no esté guardada.
 */
export function feedDescription(artwork) {
  const direct = clean(artwork?.description_en) || clean(artwork?.description)
  if (direct) return direct
  return [
    clean(artwork?.title),
    clean(artwork?.series),
    clean(artwork?.year),
    clean(artwork?.medium_en) || clean(artwork?.medium),
    clean(artwork?.technique_en) || clean(artwork?.technique),
    clean(artwork?.dimensions),
  ]
    .filter(Boolean)
    .join(', ')
}

/** URL de imagen absoluta HTTPS; rutas locales se resuelven contra el dominio canónico. */
export function absoluteImageUrl(url) {
  const u = clean(url)
  if (!u) return ''
  if (u.startsWith('//') || /\.(mp4|webm|mov|m4v)([?#]|$)/i.test(u))return ''
  if (/^https:\/\//i.test(u)) {
    try {
      const parsed=new URL(u)
      return parsed.username || parsed.password || /\/object\/(sign|authenticated)\//.test(parsed.pathname) ? '' : parsed.href
    } catch {return ''}
  }
  if (u.startsWith('/')) return absoluteUrl(u)
  return ''
}

/**
 * Imagen principal + adicionales (secondary_images y filas de artwork_images,
 * en su orden). La principal nunca se duplica y los videos no entran al feed.
 */
export function feedImages(artwork, imageRows = []) {
  const main = absoluteImageUrl(artwork?.primary_image_url)
  const seen = new Set(main ? [main] : [])
  const additional = []
  const push = (url) => {
    const abs = absoluteImageUrl(url)
    if (!abs || seen.has(abs)) return
    seen.add(abs)
    additional.push(abs)
  }
  ;(artwork?.secondary_images || []).forEach(push)
  ;[...(imageRows || [])]
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
    .forEach((row) => {
      const isVideo =
        row?.media_type === 'video' || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(row?.image_url || '')
      if (!isVideo) push(row?.image_url)
    })
  return { main, additional }
}

/** g:price con formato estricto «14900.00 MXN»: sin $, comas ni separadores locales. */
export function feedPrice(artwork) {
  const { price } = getArtworkCommercePresentation(artwork)
  if (price === null) return null
  return `${price.toFixed(2)} ${FEED_CURRENCY}`
}

export function seriesForArtwork(artwork, seriesRows = []) {
  return (seriesRows || []).find((row) => belongsToSeries(artwork, row)) || null
}

/**
 * Motivo de exclusión del feed, o null si la obra es elegible.
 * Orden de diagnóstico: publicación → página pública → serie →
 * disponibilidad → modo de precio → precio → imagen.
 */
export function feedExclusionReason(artwork, seriesRows = [], now = new Date()) {
  if (!artwork) return 'DRAFT'
  const status = String(artwork.status || '').toUpperCase()
  if (!['AVAILABLE', 'OWNED'].includes(status)) return status === 'DRAFT' ? 'DRAFT' : 'HIDDEN'
  if (!clean(artwork.sku)) return 'NO_PUBLIC_PAGE'
  if (!isHomeEligible(artwork, seriesRows, now)) return 'INACTIVE_SERIES'
  if (getAvailability(artwork) !== 'AVAILABLE') return 'SOLD'
  if (getPriceDisplayMode(artwork) === 'CONTACT_FOR_PRICE') return 'PRICE_ON_REQUEST'
  if (feedPrice(artwork) === null) return 'NO_PRICE'
  if (!absoluteImageUrl(artwork.primary_image_url)) return 'MISSING_IMAGE'
  return null
}

export function isFeedEligible(artwork, seriesRows = [], now = new Date()) {
  return feedExclusionReason(artwork, seriesRows, now) === null
}

/** Mapeo obra → atributos Google Merchant (item ya elegible). */
export function buildFeedItem(artwork, seriesRows = [], imageRows = []) {
  const series = seriesForArtwork(artwork, seriesRows)
  const { main, additional } = feedImages(artwork, imageRows)
  const medium = clean(artwork?.medium_en) || clean(artwork?.medium) || 'Painting'
  return {
    id: feedItemId(artwork),
    title: feedTitle(artwork),
    description: feedDescription(artwork),
    link: absoluteUrl(`/artwork/${encodeURIComponent(clean(artwork.sku))}`),
    image_link: main,
    additional_image_links: additional,
    availability: 'in_stock',
    price: feedPrice(artwork),
    condition: 'new',
    brand: FEED_BRAND,
    identifier_exists: 'no',
    product_type: `Art > Original Art > ${medium}`,
    custom_label_0: clean(series?.title) || clean(artwork?.series) || null,
    custom_label_1: 'Original Artwork',
  }
}

const merchantPrintFields = ['size', 'material', 'color']

export function buildPrintFeedData(rows, withoutPublicPage = new Set(), market = null) {
  const {country,currency,lang}=market || {country:'MX',currency:FEED_CURRENCY,lang:'es'}
  const excluded = []
  const groups = new Map()
  const items = []
  for (const row of rows) {
    const image = clean(row.gallery?.[0]?.url)
    const imageLink = image.startsWith('//') ? '' : absoluteImageUrl(image)
    const quote = marketVariant(row, country, currency)
    let reason
    if (!isCommerceId(row.id) || !clean(row.artworkSku) || isCommerceId(row.artworkSku) ||
        !clean(row.artworkTitle) || withoutPublicPage.has(row.artworkId)) {
      reason = 'PRINT_NO_PUBLIC_PAGE'
    } else if (!row.countries.includes(country)) {
      reason = market ? 'MARKET_UNAVAILABLE' : 'PRINT_MX_UNAVAILABLE'
    } else if (!quote || !(quote.amountMinor > 0)) {
      reason = !market ? 'PRINT_NO_MXN_PRICE' :
        row.priceBooks?.some(book=>book.country===country && book.currency!==currency && marketVariant(row,country,book.currency))
          ? 'CURRENCY_MISMATCH' : 'NO_PRICE'
    } else if (market && (quote.currency!==currency || quote.explanation!=='country_book')) {
      reason = quote.currency!==currency ? 'CURRENCY_MISMATCH' : 'NO_PRICE'
    } else if (!imageLink) {
      reason = 'PRINT_MISSING_IMAGE'
    }
    if (reason) {
      excluded.push({ id: row.id, sku: row.artworkSku, title: row.artworkTitle, reason })
      continue
    }
    const choices = customerPrintChoices(row)
    const label = (field) => clean(customerPrintLabel(field, choices[field], (es,en) => lang==='en' ? en : es))
    const specifications = ['size', 'paper', 'frame', 'border'].filter(field => choices[field]).map(label)
    const name=lang==='en' && row.artworkTitleEn || row.artworkTitle
    const title = [name, ...specifications].join(' · ')
    const item = {
      id: 'print-' + row.id,
      title: title.slice(0, 150).trim(),
      description: [(lang==='en' ? 'Fine art print of ' : 'Impresión artística de ') + name + '.', ...specifications].join(' '),
      link: absoluteUrl(artworkPrintHref(row.artworkSku, { variant: row.id, country, lang }) + (market ? '&merchant=1&currency='+currency : '')),
      image_link: imageLink,
      availability: 'in_stock',
      price: (quote.amountMinor / 100).toFixed(2) + ' ' + currency,
      condition: 'new',
      brand: FEED_BRAND,
      identifier_exists: 'no',
      product_type: 'Art > Fine Art Prints',
      custom_label_0: clean(row.series),
      custom_label_1: 'Fine Art Print',
      size: choices.size ? label('size') : null,
      material: choices.paper ? label('paper') : null,
      color: choices.frame_color ? label('frame_color') : null,
    }
    items.push(item)
    if (!groups.has(row.artworkSku)) groups.set(row.artworkSku, { artworkId: row.artworkId, items: [] })
    groups.get(row.artworkSku).items.push(item)
  }
  for (const { artworkId, items: group } of groups.values()) {
    // Merchant groups require differences in supported variant attributes.
    // Different borders alone are not a supported grouping axis.
    if (group.length < 2 || !isCommerceId(artworkId)) continue
    const fields = merchantPrintFields.filter(field => group.every(item => item[field]))
    const signatures = new Set(group.map(item => JSON.stringify(fields.map(field => item[field]))))
    if (signatures.size === group.length) for (const item of group) item.item_group_id = 'print-' + artworkId
  }
  return { items, excluded }
}

function gTag(name, value) {
  if (value === null || value === undefined || value === '') return ''
  return `      <g:${name}>${escapeXml(value)}</g:${name}>\n`
}

/** RSS 2.0 con namespace Google Merchant, UTF-8. */
export function buildMerchantFeed(items = []) {
  const body = (items || [])
    .map((item) => {
      let xml = '    <item>\n'
      xml += gTag('id', item.id)
      xml += gTag('item_group_id', item.item_group_id)
      for (const field of merchantPrintFields) xml += gTag(field, item[field])
      xml += gTag('title', item.title)
      xml += gTag('description', item.description)
      xml += gTag('link', item.link)
      xml += gTag('image_link', item.image_link)
      for (const extra of item.additional_image_links || []) xml += gTag('additional_image_link', extra)
      xml += gTag('availability', item.availability)
      xml += gTag('price', item.price)
      if (item.sale_price) {
        if(!/^\d+\.\d{2} [A-Z]{3}$/.test(item.sale_price) || item.sale_price.slice(-3)!==item.price.slice(-3))
          throw new Error('merchant_sale_currency')
        xml+=gTag('sale_price',item.sale_price)
      }
      if (item.shipping) {
        const {country,service,price}=item.shipping
        if (!/^\d+\.\d{2} [A-Z]{3}$/.test(price) || price.slice(-3)!==item.price.slice(-3))
          throw new Error('merchant_shipping_currency')
        xml += '      <g:shipping>\n'+gTag('country',country)+gTag('service',service)+gTag('price',price)+'      </g:shipping>\n'
      }
      xml += gTag('condition', item.condition)
      xml += gTag('brand', item.brand)
      xml += gTag('identifier_exists', item.identifier_exists)
      xml += gTag('product_type', item.product_type)
      xml += gTag('custom_label_0', item.custom_label_0)
      xml += gTag('custom_label_1', item.custom_label_1)
      xml += '    </item>\n'
      return xml
    })
    .join('')
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">\n` +
    `  <channel>\n` +
    `    <title>${escapeXml(FEED_CHANNEL_TITLE)}</title>\n` +
    `    <link>${escapeXml(SITE_URL)}</link>\n` +
    `    <description>${escapeXml(FEED_CHANNEL_DESCRIPTION)}</description>\n` +
    body +
    `  </channel>\n</rss>\n`
  )
}
