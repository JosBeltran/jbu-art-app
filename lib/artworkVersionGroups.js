export function artworkVersionGroups(artworks) {
  const byId = new Map(artworks.map(row => [row.id, row]))
  const groups = new Map()
  for (const row of artworks) {
    let root = row
    let depth = 0
    const seen = new Set([row.id])
    while (byId.has(root.version_parent_id) && !seen.has(root.version_parent_id)) {
      root = byId.get(root.version_parent_id)
      depth++
      seen.add(root.id)
    }
    if (root.version_parent_id) continue
    if (!groups.has(root.id)) groups.set(root.id, { root, records: [] })
    groups.get(root.id).records.push({ ...row, depth })
  }
  return [...groups.values()].map(group => {
    const records = group.records.sort((a, b) =>
      (a.version_display_order ?? Infinity) - (b.version_display_order ?? Infinity) ||
      b.depth - a.depth || Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id))
    const current = records.find(row => !row.is_historical_version &&
      (row.version_kind !== 'SUCCESSOR' || row.version_published_at))
    return {
      root: group.root,
      current,
      historical: records.filter(row => row.is_historical_version),
      drafts: records.filter(row => row.version_kind === 'SUCCESSOR' && !row.version_published_at),
    }
  }).sort((a, b) => (a.current || a.root).title.localeCompare((b.current || b.root).title))
}

/** The public detail needs a reachable current version in the same public family. */
export function publicHistoricalArtworkIds(artworks) {
  const parents = new Set(artworks.map(row => row.version_parent_id).filter(Boolean))
  return new Set(artworkVersionGroups(artworks.filter(row => row.version_parent_id || parents.has(row.id)))
    .filter(group => group.current)
    .flatMap(group => group.historical.map(row => row.id)))
}
