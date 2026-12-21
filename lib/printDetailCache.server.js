import 'server-only'
import { revalidateTag, unstable_cache } from 'next/cache'

const tag = 'public-print-detail'
const sceneTag = 'public-print-scenes'

export function cachePrintDetail(key, read) {
  if(key.startsWith('commercial-deflate-')){
    return artworkId=>unstable_cache(read,['commercial-gallery-v1',key],{
      tags:[tag,'commercial-art-'+artworkId],revalidate:86_400,
    })(artworkId)
  }
  return unstable_cache(read, ['public-print-detail-v1', key], {
    tags: [tag],
    revalidate: 86_400,
  })
}

export function cachePrintScenes(key, read) {
  return unstable_cache(read, ['public-print-scenes-v1', key], {
    tags: [tag, sceneTag],
    revalidate: 86_400,
  })
}

export function invalidatePrintScenes() {
  revalidateTag(sceneTag, { expire: 0 })
}

export function invalidatePrintDetail() {
  // Web requests after an admin save should block on fresh data.
  revalidateTag(tag, { expire: 0 })
}

const catalogWrites = new Set([
  'linkProviderCandidate', 'transitionPublication', 'approvePrice', 'activateBook',
  'removeCommercialImage', 'selectCommercialPrimary', 'refreshPublicPrints',
])

export function invalidatePrintCatalogWrite(operation, result) {
  if (catalogWrites.has(operation) ||
      (operation === 'enableStudioMarket' && result.some(row => row.priceEntryId)) ||
      (operation === 'publishStudioVariants' && result.some(row => row.published))) {
    invalidatePrintDetail()
  }
}
