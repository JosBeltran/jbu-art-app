import { PrintAssetError } from './printAssetLayout.js'
// Caller must verify Admin before passing a service client. No original-sale fields are written.
export async function enableCoveragePrints(db, artwork) {
  if (artwork.status === 'ARCHIVED') throw new PrintAssetError('artwork_archived', 409)
  if (artwork.allows_prints === true) return { allows_prints: true }
  const { data, error } = await db.from('artworks').update({ allows_prints: true })
    .eq('id', artwork.id).neq('status', 'ARCHIVED').select('id,allows_prints').maybeSingle()
  if (error) throw error
  if (data?.id !== artwork.id || data.allows_prints !== true) throw new PrintAssetError('activation_failed', 409)
  return { allows_prints: true }
}
