export async function digest(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    n => n.toString(16).padStart(2,'0')).join('')
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]))
  return value
}
export async function identity(spec, previewHash, view, template) {
  if (!spec?.provider || !spec.uid || !spec.sku || !spec.art || !spec.version ||
      !spec.family || !spec.border || !spec.orientation || !spec.frontMm ||
      !/^[a-f0-9]{64}$/.test(previewHash) || !view || !template.trim()) throw Error('Identidad incompleta')
  const payload = canonical({schema:1, spec, previewHash, view, template})
  return digest(new TextEncoder().encode(JSON.stringify(payload)))
}
// A standalone review cannot attest rights or publish. Only server-verified records
// would be eligible in a future integration.
export function resolve(surface, key, record) {
  if (['room','curation'].includes(surface)) return 'dynamic'
  if (!['individual','gallery'].includes(surface) || !key || record?.key !== key ||
      record?.status !== 'approved' || record.rights !== true || record.exact !== true ||
      record.localPublicCopy !== true || record.current !== true) return 'jbu'
  if (surface === 'individual' && (!record.primary || !record.scaleVerified)) return 'jbu'
  return record.view === 'front' || (surface === 'gallery' && ['scene','detail'].includes(record.view))
    ? 'official' : 'jbu'
}
