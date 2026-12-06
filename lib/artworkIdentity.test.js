import { test, expect } from 'bun:test'
import { artworkKind, matchesArtworkKind, artworkIdentityPayload } from './artworkIdentity'

test('fotografía se guarda como tipo de obra sin cambiar la edición ni prints', () => {
  expect(artworkIdentityPayload('PHOTOGRAPHY', '')).toEqual({ artwork_kind: 'PHOTOGRAPHY', artist_profile_id: null })
})
test('pintura conserva su clasificación', () => {
  expect(artworkIdentityPayload('PAINTING', '')).toEqual({ artwork_kind: 'PAINTING', artist_profile_id: null })
})
test('se puede cargar sin autor y asignarlo después', () => {
  const id = 'd6700fed-08c6-4434-9ebd-1c5bfb10bf24'
  expect(artworkIdentityPayload('PHOTOGRAPHY', id).artist_profile_id).toBe(id)
})
test('el tipo se filtra independientemente de edición limitada o print abierto', () => {
  expect(matchesArtworkKind({ artwork_kind: 'PHOTOGRAPHY', physical_edition_type: 'LIMITED_EDITION', allows_prints: true }, 'PHOTOGRAPHY')).toBe(true)
  expect(matchesArtworkKind({ artwork_kind: 'PAINTING' }, 'PHOTOGRAPHY')).toBe(false)
})
test('obras anteriores conservan pintura y todos incluye ambos tipos', () => {
  expect(artworkKind(null)).toBe('PAINTING')
  expect(matchesArtworkKind({ artwork_kind: 'PHOTOGRAPHY' }, 'ALL')).toBe(true)
})
test('rechaza un autor que no sea un perfil UUID y un tipo desconocido', () => {
  expect(() => artworkIdentityPayload('PHOTOGRAPHY', 'nombre')).toThrow()
  expect(() => artworkIdentityPayload('OTHER', '')).toThrow()
})
test('escultura conserva su tipo y no se mezcla con pintura', () => {
  expect(artworkIdentityPayload('SCULPTURE', '')).toEqual({ artwork_kind: 'SCULPTURE', artist_profile_id: null })
  expect(matchesArtworkKind({artwork_kind:'SCULPTURE'}, 'PAINTING')).toBe(false)
})
test('obra sobre papel requiere clasificación explícita sin inferirla de la técnica', () => {
  expect(artworkIdentityPayload('WORK_ON_PAPER', '').artwork_kind).toBe('WORK_ON_PAPER')
  expect(matchesArtworkKind({artwork_kind:'PAINTING',medium:'Óleo sobre papel'}, 'WORK_ON_PAPER')).toBe(false)
})
