export function artworkKind(value) {
  return value === 'PHOTOGRAPHY' ? 'PHOTOGRAPHY' : 'PAINTING'
}

export function matchesArtworkKind(artwork, kind) {
  return kind === 'ALL' || artworkKind(artwork?.artwork_kind) === kind
}

export function artworkIdentityPayload(kind, artistProfileId) {
  if (!['PAINTING', 'PHOTOGRAPHY'].includes(kind)) throw new Error('Tipo de obra inválido')
  if (artistProfileId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(artistProfileId)) {
    throw new Error('Perfil de artista inválido')
  }
  return { artwork_kind: kind, artist_profile_id: artistProfileId || null }
}