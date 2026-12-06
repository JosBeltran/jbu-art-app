export const ARTWORK_KINDS = ['PAINTING', 'PHOTOGRAPHY', 'SCULPTURE', 'WORK_ON_PAPER']

export function artworkKind(value) {
  return ARTWORK_KINDS.includes(value) ? value : 'PAINTING'
}

export function artworkKindLabel(kind, t) {
  const labels = { PAINTING: ['Pintura', 'Painting'], PHOTOGRAPHY: ['Fotografía', 'Photography'], SCULPTURE: ['Escultura', 'Sculpture'], WORK_ON_PAPER: ['Obras sobre papel', 'Works on Paper'] }
  const label = labels[artworkKind(kind)]
  return t(label[0], label[1])
}

export function matchesArtworkKind(artwork, kind) {
  return kind === 'ALL' || artworkKind(artwork?.artwork_kind) === kind
}

export function artworkIdentityPayload(kind, artistProfileId) {
  if (!ARTWORK_KINDS.includes(kind)) throw new Error('Tipo de obra inválido')
  if (artistProfileId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(artistProfileId)) throw new Error('Perfil de artista inválido')
  return { artwork_kind: kind, artist_profile_id: artistProfileId || null }
}
