import { describe, expect, test } from 'bun:test'
import { normalizeSlug, validateApplication, applicationState } from './artistApplication'

describe('normalizeSlug', () => {
  test('quita acentos, espacios y símbolos sueltos', () => {
    expect(normalizeSlug('  Ána  Ríos—Z  ')).toBe('ana-rios-z')
  })

  test('normaliza el nombre del artista del estudio', () => {
    expect(normalizeSlug('Josué Beltrán Uresti')).toBe('josue-beltran-uresti')
  })

  test('no deja guiones al inicio ni al final', () => {
    expect(normalizeSlug('---Fotografía---')).toBe('fotografia')
  })

  test('vacío devuelve cadena vacía', () => {
    expect(normalizeSlug(null)).toBe('')
  })
})

describe('validateApplication', () => {
  test('un borrador completo es válido y normaliza el slug', () => {
    const result = validateApplication({
      display_name: 'Ana Ríos',
      slug: '',
      statement_es: 'Fotografía documental del norte de México.',
      portfolio_url: 'https://anarios.example',
      contact_email: 'ana@anarios.example',
    })
    expect(result.ok).toBe(true)
    expect(result.values.slug).toBe('ana-rios')
    expect(result.values.display_name).toBe('Ana Ríos')
  })

  test('rechaza un nombre demasiado corto', () => {
    const result = validateApplication({ display_name: 'A' })
    expect(result.ok).toBe(false)
    expect(result.errors.display_name).toBe('invalid_name')
  })

  test('rechaza un slug que se reduce a nada', () => {
    const result = validateApplication({ display_name: 'Ana Ríos', slug: '!!!' })
    expect(result.ok).toBe(false)
    expect(result.errors.slug).toBe('invalid_slug')
  })

  test('rechaza un texto de más de 4000 caracteres', () => {
    const result = validateApplication({ display_name: 'Ana Ríos', statement_es: 'x'.repeat(4001) })
    expect(result.errors.statement_es).toBe('too_long')
  })

  test('rechaza un portafolio que no es dirección', () => {
    const result = validateApplication({ display_name: 'Ana Ríos', portfolio_url: 'anarios.example' })
    expect(result.errors.portfolio_url).toBe('invalid_url')
  })

  test('rechaza un correo sin dominio', () => {
    const result = validateApplication({ display_name: 'Ana Ríos', contact_email: 'ana@' })
    expect(result.errors.contact_email).toBe('invalid_email')
  })

  test('los campos opcionales vacíos no generan errores', () => {
    const result = validateApplication({ display_name: 'Ana Ríos', portfolio_url: '', contact_email: '' })
    expect(result.ok).toBe(true)
    expect(result.values.portfolio_url).toBeNull()
    expect(result.values.contact_email).toBeNull()
  })
})

describe('applicationState', () => {
  test('sin fila todavía no hay solicitud', () => {
    expect(applicationState(null)).toBe('none')
  })

  test('cada estado de la base de datos se traduce', () => {
    expect(applicationState({ status: 'pending' })).toBe('pending')
    expect(applicationState({ status: 'approved' })).toBe('approved')
    expect(applicationState({ status: 'rejected' })).toBe('rejected')
  })
})
