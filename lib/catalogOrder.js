const normalize = value => String(value ?? '').trim().toUpperCase()
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0
const alphabet = new Intl.Collator('es', { numeric: true, sensitivity: 'base' })

// Resolve titles once, including legacy names. Never override an explicit FK.
export function catalogOrder(artworks, series, order = 'CURATED', label = name => name) {
  const byId = new Map(series.map(row => [row.id, row]))
  const byTitle = new Map(series.map(row => [normalize(row.title), row]))
  const curated = order === 'CURATED'
  const grouped = curated || order === 'SERIES'
  const rows = artworks.map(art => {
    const row = art.series_id ? byId.get(art.series_id) : byTitle.get(normalize(art.series))
    const name = (row?.title || art.series || '').trim()
    const priority = Number(row?.home_order)
    return {
      art,
      name: normalize(label(name) || name),
      group: row?.id || normalize(name),
      rank: curated && priority ? priority : Infinity,
      main: Number(row?.main_artwork_id === art.id),
      date: Date.parse(art.created_at),
    }
  })
  rows.sort((a, b) => {
    if (grouped) {
      const group = Number(!a.name) - Number(!b.name) || compare(a.rank, b.rank)
        || alphabet.compare(a.name, b.name) || compare(a.group, b.group)
      if (group) return group
      if (a.main !== b.main) return b.main - a.main
    }
    return Number(isNaN(a.date)) - Number(isNaN(b.date))
      || (order === 'OLDEST' ? a.date - b.date : b.date - a.date)
      || compare(a.art.id, b.art.id)
  })
  return rows.map(row => row.art)
}

// Only integer permutations cross the server boundary, never duplicate artwork objects.
export function catalogIndexes(artworks, series) {
  const positions = new Map(artworks.map((a, i) => [a.id, i]))
  const indexes = rows => rows.map(a => positions.get(a.id))
  const price = a => Number(a.base_price_mxn || a.calculated_price_mxn || 0)
  const sorted = comparator => indexes([...artworks].sort((a, b) => comparator(a,b) || compare(a.id,b.id)))
  const result = {
    PRICE_ASC: sorted((a,b) => price(a) - price(b)),
    PRICE_DESC: sorted((a,b) => price(b) - price(a)),
    RECENT: indexes(catalogOrder(artworks, series, 'RECENT')),
    OLDEST: indexes(catalogOrder(artworks, series, 'OLDEST')),
  }
  for (const lang of ['es', 'en']) {
    const names = new Map(series.map(row => [normalize(row.title),
      (lang === 'en' && row.name_en) || row.name_es || row.title]))
    const title = a => (lang === 'en' && a.title_en) || a.title || ''
    const collator = new Intl.Collator(lang)
    result['TITLE_' + lang] = sorted((a,b) => collator.compare(title(a), title(b)))
    result['SERIES_' + lang] = indexes(catalogOrder(artworks, series, 'SERIES', name => names.get(normalize(name))))
  }
  return result
}
