'use client'

import { useI18n } from '@/components/I18nProvider'
import { JBUPageHeader } from '@/components/jbu/JBUEditorial'

export default function CatalogHero() {
  const { t } = useI18n()

  return <JBUPageHeader compact
    label={t('JBU · Archivo de obra', 'JBU · Works archive')}
    title={t('Arte contemporáneo original', 'Original Contemporary Art')}
    intro={t(
      'Explora las obras originales por técnica, serie y disponibilidad.',
      'Explore original artworks by technique, series and availability.'
    )}
  />
}
