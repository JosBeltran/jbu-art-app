'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Button, InlineNotification, TextArea, TextInput } from '@carbon/react'
import { useI18n } from '@/components/I18nProvider'
import { authHeaders } from '@/lib/authHeaders'
import { normalizeSlug, validateApplication } from '@/lib/artistApplication'

import styles from './ArtistApply.module.css'

const endpoint = '/api/artist-application'

async function request(method, body) {
  const headers = await authHeaders()
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(endpoint, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.error || 'application_unavailable'), { result })
  return result
}

/**
 * Solicitud de alta de artista. El visitante propone nombre, slug y un texto
 * breve; el Admin decide. La escritura la autoriza la base de datos con el
 * token del propio visitante.
 */
export default function ArtistApplyPage() {
  return <div className={styles.page}><ArtistApplyContent /></div>
}

function ArtistApplyContent() {
  const { t } = useI18n()
  const [state, setState] = useState('loading')
  const [draft, setDraft] = useState({ display_name: '', slug: '', statement_es: '', portfolio_url: '', contact_email: '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const slugPreview = useMemo(() => normalizeSlug(draft.slug || draft.display_name), [draft.slug, draft.display_name])

  useEffect(() => {
    (async () => {
      try {
        const result = await request('GET')
        setState(result.state || 'none')
      } catch (e) {
        setState(e.message === 'unauthorized' ? 'signed_out' : 'error')
        if (e.message !== 'unauthorized') setError(e.message)
      }
    })()
  }, [])

  const submit = async () => {
    const check = validateApplication(draft)
    setErrors(check.errors)
    if (!check.ok) return
    setBusy(true)
    setError('')
    try {
      const result = await request('POST', check.values)
      setState(result.state || 'pending')
    } catch (e) {
      if (e.message === 'slug_taken') setErrors({ slug: 'slug_taken' })
      else setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (state === 'loading') return <p className={styles.loading}>{t('Cargando…', 'Loading…')}</p>

  if (state === 'signed_out') {
    return (
      <div className={styles.status}>
        <h1 className={styles.title}>{t('Vender con nosotros', 'Sell with us')}</h1>
        <p>{t('Necesitas una cuenta para solicitar el alta de artista.', 'You need an account to request an artist profile.')}</p>
        <div className={styles.actions}>
          <Link href="/signup"><Button>{t('Crear cuenta', 'Create account')}</Button></Link>
          <Link href="/login"><Button kind="tertiary">{t('Iniciar sesión', 'Sign in')}</Button></Link>
        </div>
      </div>
    )
  }

  if (state === 'pending') {
    return (
      <div className={styles.status}>
        <h1 className={styles.title}>{t('Solicitud enviada', 'Application sent')}</h1>
        <p>{t('Un administrador revisará tu solicitud. Puedes cerrar esta página sin problema.', 'An administrator will review your application. You can close this page.')}</p>
      </div>
    )
  }

  if (state === 'approved') {
    return (
      <div className={styles.status}>
        <h1 className={styles.title}>{t('Solicitud aprobada', 'Application approved')}</h1>
        <p>{t('Tu perfil de artista está activo. Publica tus obras y, cuando quieras aparecer en público, avisa al estudio para activar tu mes.', 'Your artist profile is active. Publish your work, and when you want to appear publicly, tell the studio to activate your month.')}</p>
      </div>
    )
  }

  return (
    <div className={styles.panel}>
      <header className={styles.intro}>
        <h1 className={styles.title}>{t('Solicita tu perfil de artista', 'Request your artist profile')}</h1>
        <p className={styles.description}>
          {t('Cuéntanos quién eres y qué quieres vender. Un administrador revisa la solicitud.',
              'Tell us who you are and what you want to sell. An administrator reviews the request.')}
        </p>
      </header>

      {state === 'rejected' && (
        <InlineNotification kind="warning" lowContrast hideCloseButton
          title={t('Tu solicitud anterior no fue aprobada', 'Your previous application was not approved')}
          subtitle={t('Puedes enviarla de nuevo con más información.', 'You can send it again with more information.')} />
      )}

      {error && <InlineNotification kind="error" lowContrast title={t('Error', 'Error')} subtitle={error}
        onCloseButtonClick={() => setError('')} />}

      <div className={styles.fields}>
      <TextInput
        id="artist-display-name"
        labelText={t('Nombre con el que firmas tu obra', 'Name you sign your work with')}
        value={draft.display_name}
        onChange={(e) => setDraft({ ...draft, display_name: e.target.value })}
        invalid={Boolean(errors.display_name)}
        invalidText={t('Escribe entre 2 y 120 caracteres.', 'Write between 2 and 120 characters.')}
      />

      <TextInput
        id="artist-profile-link"
        labelText={t('Enlace de tu perfil', 'Your profile link')}
        helperText={`/artist/${slugPreview || '…'}`}
        value={draft.slug}
        placeholder={slugPreview}
        onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
        invalid={Boolean(errors.slug)}
        invalidText={errors.slug === 'slug_taken'
          ? t('Ese enlace ya está tomado. Prueba con otro.', 'That link is already taken. Try another one.')
          : t('Entre 2 y 60 caracteres, sin acentos ni espacios.', 'Between 2 and 60 characters, no accents or spaces.')}
      />

      </div>

      <TextArea
        id="artist-statement"
        rows={5}
        labelText={t('Sobre ti y tu obra', 'About you and your work')}
        value={draft.statement_es}
        onChange={(e) => setDraft({ ...draft, statement_es: e.target.value })}
        invalid={Boolean(errors.statement_es)}
        invalidText={t('Máximo 4000 caracteres.', 'Maximum 4000 characters.')}
      />

      <div className={styles.fields}>
      <TextInput
        id="artist-portfolio"
        labelText={t('Portafolio o redes (opcional)', 'Portfolio or social link (optional)')}
        value={draft.portfolio_url}
        onChange={(e) => setDraft({ ...draft, portfolio_url: e.target.value })}
        invalid={Boolean(errors.portfolio_url)}
        invalidText={t('Escribe una dirección que empiece por http:// o https://', 'Write an address starting with http:// or https://')}
      />

      <TextInput
        id="artist-contact-email"
        labelText={t('Correo de contacto (opcional)', 'Contact email (optional)')}
        value={draft.contact_email}
        onChange={(e) => setDraft({ ...draft, contact_email: e.target.value })}
        invalid={Boolean(errors.contact_email)}
        invalidText={t('Ese correo no parece válido.', 'That email does not look valid.')}
      />

      </div>

      <div className={styles.footer}>
        <Button onClick={submit} disabled={busy}>
          {busy ? t('Enviando…', 'Sending…') : t('Enviar solicitud', 'Send application')}
        </Button>
      </div>
    </div>
  )
}
