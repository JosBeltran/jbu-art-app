'use client'

import { useEffect, useState } from 'react'
import { authHeaders } from '@/lib/authHeaders'
import { supabase } from '@/lib/supabaseClient'
import {
  Button,
  InlineLoading,
  InlineNotification,
  StructuredListBody,
  StructuredListCell,
  StructuredListHead,
  StructuredListRow,
  StructuredListWrapper,
  Tag,
} from '@carbon/react'
import { Copy, Launch } from '@carbon/icons-react'
import { useI18n } from '@/components/I18nProvider'
import { FEED_URL, feedExclusionReason, FEED_ARTWORK_FIELDS } from '@/lib/googleMerchant'
import styles from '../artworks/[id]/edit/EditArtwork.module.css'

const REASON_LABELS = {
  PRINT_NO_PUBLIC_PAGE: ['Sin ficha pública', 'No public print page'],
  PRINT_MX_UNAVAILABLE: ['No disponible para México', 'Unavailable in Mexico'],
  PRINT_NO_MXN_PRICE: ['Sin precio vigente en MXN', 'No current MXN price'],
  PRINT_MISSING_IMAGE: ['Sin imagen pública', 'No public image'],
  DRAFT: ['Borrador', 'Draft'],
  HIDDEN: ['Oculta', 'Hidden'],
  INACTIVE_SERIES: ['Serie inactiva', 'Inactive series'],
  SOLD: ['Vendida', 'Sold'],
  PRICE_ON_REQUEST: ['Consultar precio', 'Price on request'],
  NO_PRICE: ['Sin precio', 'No price'],
  MISSING_IMAGE: ['Sin imagen', 'Missing image'],
  NO_PUBLIC_PAGE: ['Sin página pública', 'No public page'],
}

/**
 * Google Merchant Center — sección informativa del Admin.
 * Muestra la URL del feed y un diagnóstico en vivo de elegibilidad
 * calculado con las mismas reglas compartidas que usa el feed.
 */
export default function AdminMerchantPage() {
  const { t } = useI18n()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(null)
  const [eligible, setEligible] = useState([])
  const [excluded, setExcluded] = useState([])
  const [copied, setCopied] = useState(false)
  const [prints, setPrints] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const response = await fetch('/api/admin/merchant/prints', { headers: await authHeaders() })
        if (!response.ok) throw new Error('merchant_print_diagnostic_failed')
        const data = await response.json()
        if (!cancelled) setPrints(data)
      } catch {
        if (!cancelled) setPrints({ failed: true })
      }
    }
    load()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    async function load() {
      const [{ data: artworks, error: artworksError }, { data: seriesRows, error: seriesError }] =
        await Promise.all([
          supabase.from('artworks').select(FEED_ARTWORK_FIELDS),
          supabase.from('series').select('id, title, editorial_status, auto_launch, launch_date'),
        ])
      if (cancelled) return
      if (artworksError || seriesError || !artworks || !seriesRows) {
        const error = artworksError || seriesError
        console.error('Merchant diagnostic lookup failed:', artworksError || seriesError)
        setFailed({ section: artworksError ? 'artworks' : 'series', code: error?.code || 'NO_DATA' })
        setLoading(false)
        return
      }
      const ok = []
      const out = []
      for (const artwork of artworks) {
        const reason = feedExclusionReason(artwork, seriesRows)
        if (reason) out.push({ artwork, reason })
        else ok.push(artwork)
      }
      setEligible(ok)
      setExcluded(out)
      setLoading(false)
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  const copyFeedUrl = async () => {
    try {
      await navigator.clipboard?.writeText(FEED_URL)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className={styles.shell}>
      <div className={styles.inner}>
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>Google Merchant Center</p>
            <h1 className={styles.title}>{t('Feed de productos', 'Product feed')}</h1>
          </div>
        </header>

        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <div>
              <h2 className={styles.sectionTitle}>{t('URL del feed', 'Feed URL')}</h2>
              <p className={styles.sectionHelp}>
                {t(
                  'Se genera dinámicamente desde obras publicadas y variantes de prints comprables en México. Google lo lee solo; aquí no se edita nada.',
                  'Generated dynamically from published artworks and print variants available for purchase in Mexico. Google reads it; nothing is edited here.'
                )}
              </p>
            </div>
          </div>
          <p style={{ wordBreak: 'break-all', margin: '0 0 1rem' }}>{FEED_URL}</p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button kind="primary" renderIcon={Copy} onClick={copyFeedUrl}>
              {copied ? t('Copiada', 'Copied') : t('Copiar URL', 'Copy URL')}
            </Button>
            <Button kind="tertiary" renderIcon={Launch} href={FEED_URL} target="_blank">
              {t('Abrir feed', 'Open feed')}
            </Button>
          </div>
        </section>

        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <div>
              <h2 className={styles.sectionTitle}>{t('Elegibilidad de originales', 'Original artwork eligibility')}</h2>
              <p className={styles.sectionHelp}>
                {t(
                  'Diagnóstico en vivo con las mismas reglas del feed y del catálogo público.',
                  'Live diagnostic using the same rules as the feed and the public catalog.'
                )}
              </p>
            </div>
          </div>
          {loading && <InlineLoading description={t('Calculando…', 'Calculating…')} />}
          {failed && (
            <InlineNotification
              kind="error"
              lowContrast
              title={t('No se pudo calcular', 'Could not compute')}
              subtitle={`${t('No se pudo leer', 'Could not read')} ${failed.section === 'artworks' ? t('obras', 'artworks') : t('series', 'series')} (${failed.code}). ${t('Vuelve a intentar.', 'Please try again.')}`}
            />
          )}
          {!loading && !failed && (
            <>
              <p>
                <Tag type="green">{t(`Originales elegibles: ${eligible.length}`, `Eligible originals: ${eligible.length}`)}</Tag>{' '}
                <Tag type="red">{t(`Originales excluidos: ${excluded.length}`, `Excluded originals: ${excluded.length}`)}</Tag>
              </p>
              {excluded.length > 0 && (
                <StructuredListWrapper>
                  <StructuredListHead>
                    <StructuredListRow head>
                      <StructuredListCell head>SKU</StructuredListCell>
                      <StructuredListCell head>{t('Obra', 'Artwork')}</StructuredListCell>
                      <StructuredListCell head>{t('Motivo', 'Reason')}</StructuredListCell>
                    </StructuredListRow>
                  </StructuredListHead>
                  <StructuredListBody>
                    {excluded.map(({ artwork, reason }) => {
                      const [es, en] = REASON_LABELS[reason] || [reason, reason]
                      return (
                        <StructuredListRow key={artwork.id}>
                          <StructuredListCell>{artwork.sku || '—'}</StructuredListCell>
                          <StructuredListCell>{artwork.title || '—'}</StructuredListCell>
                          <StructuredListCell>{t(es, en)}</StructuredListCell>
                        </StructuredListRow>
                      )
                    })}
                  </StructuredListBody>
                </StructuredListWrapper>
              )}
            </>
          )}
        </section>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>{t('Elegibilidad de prints en México', 'Print eligibility in Mexico')}</h2>
          <p className={styles.sectionHelp}>{t('Se evalúan las variantes candidatas del catálogo público.', 'Checks candidate variants from the public catalog.')}</p>
          {!prints && <InlineLoading description={t('Calculando…', 'Calculating…')} />}
          {(prints?.failed || prints?.incomplete) && (
            <InlineNotification kind={prints.failed ? 'error' : 'warning'} lowContrast
              title={t('No se pudo verificar todo el catálogo de prints', 'Could not verify the entire print catalog')} />
          )}
          {prints && !prints.failed && (
            <>
              <p>
                <Tag type="green">{t(`Variantes elegibles: ${prints.eligible}`, `Eligible variants: ${prints.eligible}`)}</Tag>{' '}
                <Tag type="red">{t(`Variantes excluidas: ${prints.excluded.length}`, `Excluded variants: ${prints.excluded.length}`)}</Tag>
              </p>
              {!loading && !failed && !prints.incomplete && (
                <p>{t(`Total elegible (originales y láminas): ${eligible.length + prints.eligible}`,
                  `Total eligible (originals and prints): ${eligible.length + prints.eligible}`)}</p>
              )}
              {prints.excluded.length > 0 && (
                <StructuredListWrapper>
                  <StructuredListHead>
                    <StructuredListRow head>
                      <StructuredListCell head>{t('Variante', 'Variant')}</StructuredListCell>
                      <StructuredListCell head>{t('Obra', 'Artwork')}</StructuredListCell>
                      <StructuredListCell head>{t('Motivo', 'Reason')}</StructuredListCell>
                    </StructuredListRow>
                  </StructuredListHead>
                  <StructuredListBody>
                    {prints.excluded.map(({ id, sku, title, reason }) => (
                      <StructuredListRow key={id}>
                        <StructuredListCell>{id}</StructuredListCell>
                        <StructuredListCell>{[title, sku].filter(Boolean).join(' · ') || '—'}</StructuredListCell>
                        <StructuredListCell>{t(...(REASON_LABELS[reason] || [reason, reason]))}</StructuredListCell>
                      </StructuredListRow>
                    ))}
                  </StructuredListBody>
                </StructuredListWrapper>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
