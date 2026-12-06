// Organization edits lineage; public display order remains a separate concern.
export function versionBranchIds(records, id) {
  const ids = new Set([id])
  let changed = true
  while (changed) {
    changed = false
    for (const row of records) if (ids.has(row.version_parent_id) && !ids.has(row.id)) {
      ids.add(row.id); changed = true
    }
  }
  return [...ids]
}

export function versionOrganizationSnapshot(records) {
  return [...records].sort((a, b) => a.id.localeCompare(b.id)).map(row => ({
    id: row.id, parent: row.version_parent_id || null, kind: row.version_kind || null,
    historical: Boolean(row.is_historical_version), published: Boolean(row.version_published_at),
    position: row.version_display_order ?? null,
  }))
}

export function organizationRecords(groups, roots) {
  return groups.filter(group => roots.includes(group.root.id)).flatMap(group =>
    [group.root, group.current, ...group.historical, ...group.drafts].filter(Boolean))
    .filter((row, index, rows) => rows.findIndex(other => other.id === row.id) === index)
}

export function versionMoveIds(records, id, mode) {
  return mode === 'state' ? [id] : versionBranchIds(records, id)
}

export function versionTargetAllowed(records, id, mode, target) {
  const source = records.find(row => row.id === id)
  if (!source || !target || versionMoveIds(records, id, mode).includes(target.id)) return false
  if (target.version_kind === 'SUCCESSOR' && !target.version_published_at) return false
  return true
}
