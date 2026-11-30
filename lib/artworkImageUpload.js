import { supabase } from '@/lib/supabaseClient'
import { optimizeImageInBackground } from '@/lib/mediaOptimizer'

const imageExtensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const artworkVersionImageTypes = Object.keys(imageExtensions)

export function artworkImageError(file, strictImageTypes) {
  if (strictImageTypes ? !Object.hasOwn(imageExtensions, file.type) : !file.type.startsWith('image/')) return 'invalid_type'
  if (file.size > 25 * 1024 * 1024) return 'too_large'
  return null
}

export async function uploadArtworkImage(file, { pathPrefix, strictImageTypes }) {
  const ext = strictImageTypes ? imageExtensions[file.type] : file.name.split('.').pop()
  const name = Date.now() + '-' + Math.random().toString(36).substring(2, 8)
  const path = pathPrefix + '/' + name + '.' + ext
  const bucket = supabase.storage.from('artworks')
  const { error } = await bucket.upload(path, file, { cacheControl: '3600', upsert: !strictImageTypes })
  if (error) throw error
  const { data: { publicUrl } } = bucket.getPublicUrl(path)
  optimizeImageInBackground(publicUrl)
  return publicUrl
}
