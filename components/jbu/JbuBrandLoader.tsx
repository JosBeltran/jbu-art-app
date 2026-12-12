'use client'

import { useI18n } from '@/components/I18nProvider'
import styles from './JbuBrandLoader.module.css'

export default function JbuBrandLoader({ viewport = false }: { viewport?: boolean } = {}) {
  const { t } = useI18n()

  return <div className={`${styles.loader} ${viewport ? styles.viewport : ''}`}>
    <span className="cds--visually-hidden" role="status">{t('Cargando', 'Loading')}</span>
    <span className={styles.mark} aria-hidden="true">
      <span className={styles.ring} />
      <span className={styles.logo} />
    </span>
  </div>
}
