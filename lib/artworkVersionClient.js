import { authHeaders } from '@/lib/authHeaders'

async function adminRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options, cache: 'no-store',
    headers: { ...await authHeaders(), ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    throw Object.assign(new Error(result?.error || 'versions_unavailable'), { reference: result?.reference })
  }
  return result
}

export function versionRequest(id, options) {
  return adminRequest('/api/admin/artworks/' + encodeURIComponent(id) + '/versions', options)
}

export function versionWorkbenchRequest(options) {
  return adminRequest('/api/admin/artworks/version-workbench', options)
}
