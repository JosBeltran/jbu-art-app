'use client'

import { useI18n } from '@/components/I18nProvider'
import { JBUEditorialLabel } from '@/components/jbu/JBUEditorial'
import catalog from '@/app/catalog/Catalog.module.css'
import styles from './PrintCatalog.module.css'

export default function PrintsHero() {
  const { t } = useI18n()

  return <header className={`${catalog.hero} ${styles.hero}`}>
    <div className={`${catalog.heroInner} ${styles.heroInner}`}>
      <JBUEditorialLabel>{t('JBU · Ediciones de arte', 'JBU · Fine Art Prints')}</JBUEditorialLabel>
      <h1 className={catalog.title}>{t('Impresiones artísticas', 'Fine Art Prints')}</h1>
    </div>
  </header>
}
