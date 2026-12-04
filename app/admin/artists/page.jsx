'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button, InlineLoading, InlineNotification, Tag, TextArea } from '@carbon/react'
import { useI18n } from '@/components/I18nProvider'
import { authHeaders } from '@/lib/authHeaders'

const endpoint = '/api/admin/artists'

async function request(query = '', method = 'GET', body) {
  const headers = await authHeaders()
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(endpoint + query, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || 'artist_admin_unavailable')
  return result
}

/**
 * Cola de artistas: solicitudes pendientes y artistas ya dados de alta.
 * Aprobar crea el perfil activo y el rol; la visibilidad pública exige además
 * que el Admin le conceda el mes pagado o lo exente de renta.
 */
export default function AdminArtistsPage() {
  const { t, locale } = useI18n()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    try {
      setError('')
      setData(await request())
    } catch (e) {
      setError(e.message)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const act = async (application, action, extra = {}) => {
    setBusy(`${application.id}:${action}`)
    try {
      await request('', 'POST', { id: application.id, action, ...extra })
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy('')
    }
  }

  const pending = (data?.applications || []).filter((a) => a.status === 'pending')
  const decided = (data?.applications || []).filter((a) => a.status !== 'pending')

  return (
    <div style={{ maxWidth: 1040, display: 'grid', gap: '1.5rem' }}>
      <header>
        <p style={{ fontSize: '.75rem', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--jbu-purple)' }}>
          {t('Plataforma', 'Platform')}
        </p>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 400, margin: '.25rem 0 0' }}>
          {t('Artistas', 'Artists')}
        </h1>
      </header>

      {error && (
        <InlineNotification
          kind="error"
          lowContrast
          title={t('Error', 'Error')}
          subtitle={error === 'artist_admin_unavailable'
            ? t('Falta activar la plataforma multi-artista: corre la migración 20270110_multi_artist_identity.sql en Supabase.', 'Multi-artist platform is not enabled: run migration 20270110_multi_artist_identity.sql in Supabase.')
            : error}
          onCloseButtonClick={() => setError('')}
        />
      )}

      {!data && !error && <InlineLoading description={t('Cargando…', 'Loading…')} />}

      {data && (
        <>
          <section style={{ display: 'grid', gap: '.75rem' }}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 400, margin: 0 }}>
              {t('Solicitudes pendientes', 'Pending applications')}
              <span style={{ color: 'var(--cds-text-secondary)' }}> · {pending.length}</span>
            </h2>
            {pending.length === 0 ? (
              <p style={{ color: 'var(--cds-text-secondary)' }}>{t('No hay solicitudes por revisar.', 'No applications to review.')}</p>
            ) : pending.map((a) => (
              <article key={a.id} style={{ border: '1px solid var(--cds-border-subtle)', padding: '1rem', display: 'grid', gap: '.6rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem 1rem', alignItems: 'baseline' }}>
                  <strong>{a.display_name}</strong>
                  <span style={{ fontSize: '.8125rem', color: 'var(--cds-text-secondary)' }}>/{a.slug}</span>
                  <span style={{ fontSize: '.8125rem', color: 'var(--cds-text-secondary)' }}>
                    {new Date(a.created_at).toLocaleDateString(locale)}
                  </span>
                </div>
                {a.statement_es && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{a.statement_es}</p>}
                {a.portfolio_url && (
                  <a href={a.portfolio_url} target="_blank" rel="noreferrer" style={{ fontSize: '.875rem' }}>{a.portfolio_url}</a>
                )}
                <TextArea
                  rows={2}
                  labelText={t('Nota para el artista (opcional)', 'Note for the artist (optional)')}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    disabled={busy === `${a.id}:approve`}
                    onClick={() => act(a, 'approve')}
                  >
                    {t('Aprobar y dar de alta', 'Approve and activate')}
                  </Button>
                  <Button
                    size="sm"
                    kind="danger--tertiary"
                    disabled={busy === `${a.id}:reject`}
                    onClick={() => act(a, 'reject', { review_note: note })}
                  >
                    {t('Rechazar', 'Reject')}
                  </Button>
                </div>
              </article>
            ))}
          </section>

          <section style={{ display: 'grid', gap: '.75rem' }}>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 400, margin: 0 }}>
              {t('Artistas dados de alta', 'Activated artists')}
            </h2>
            {decided.length === 0 ? (
              <p style={{ color: 'var(--cds-text-secondary)' }}>{t('Aún no hay decisiones registradas.', 'No decisions recorded yet.')}</p>
            ) : decided.map((a) => {
              const profile = (data.profiles || []).find((p) => p.profile_id === a.user_id)
              return (
                <article key={a.id} style={{ border: '1px solid var(--cds-border-subtle)', padding: '1rem', display: 'grid', gap: '.6rem' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem 1rem', alignItems: 'baseline' }}>
                    <strong>{a.display_name}</strong>
                    <span style={{ fontSize: '.8125rem', color: 'var(--cds-text-secondary)' }}>/{a.slug}</span>
                    <Tag size="sm" type={a.status === 'approved' ? 'purple' : 'red'}>{a.status}</Tag>
                    {profile && <Tag size="sm" type={profile.is_active ? 'green' : 'gray'}>
                      {profile.is_active ? t('activo', 'active') : t('suspendido', 'suspended')}
                    </Tag>}
                  </div>
                  {a.review_note && <p style={{ margin: 0, fontSize: '.875rem' }}>{a.review_note}</p>}
                  {a.status === 'approved' && (
                    <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                      <Button size="sm" kind="tertiary" disabled={busy === `${a.id}:grant_month`}
                        onClick={() => act(a, 'grant_month')}>
                        {t('Conceder un mes', 'Grant one month')}
                      </Button>
                      <Button size="sm" kind="ghost" disabled={busy === `${a.id}:set_exempt`}
                        onClick={() => act(a, 'set_exempt', { rent_exempt: true })}>
                        {t('Exentar de renta', 'Exempt from rent')}
                      </Button>
                      <Button size="sm" kind="danger--tertiary" disabled={busy === `${a.id}:revoke_access`}
                        onClick={() => act(a, 'revoke_access')}>
                        {t('Suspender visibilidad', 'Suspend visibility')}
                      </Button>
                    </div>
                  )}
                </article>
              )
            })}
          </section>
        </>
      )}
    </div>
  )
}
