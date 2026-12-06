'use client'

import { useSearchParams } from 'next/navigation'
import { ARTWORK_KINDS, artworkKindLabel } from '@/lib/artworkIdentity'
import { useI18n } from '@/components/I18nProvider'
import { JBUPageHeader } from '@/components/jbu/JBUEditorial'

export default function CatalogHero() {
  const { t } = useI18n()
  const kind = useSearchParams().get('kind')

  return <JBUPageHeader
    label={t('JBU · Archivo de obra', 'JBU · Works archive')}
    title={ARTWORK_KINDS.includes(kind) ? artworkKindLabel(kind, t) : t('Arte contemporáneo original', 'Original Contemporary Art')}
    intro={t(
      'Obra original, series activas y proyectos de estudio. Cada pieza incluye ficha técnica y registro de autenticidad.',
      'Original works, active series and studio projects. Each piece includes technical details and an authenticity record.'
    )}
  />
}

export function PrintsHero() {
  const { t } = useI18n()

  return <JBUPageHeader label="JBU · FINE ART PRINTS" title={t('Impresiones artísticas', 'Fine Art Prints')} />
}
