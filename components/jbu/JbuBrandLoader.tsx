'use client'

import { useI18n } from '@/components/I18nProvider'
import styles from './JbuBrandLoader.module.css'

export default function JbuBrandLoader({ viewport = false, compact = false }: { viewport?: boolean, compact?: boolean } = {}) {
  const { t } = useI18n()

  return <div style={compact ? {'--loader-ring-size':'32px',background:'transparent'} as React.CSSProperties : undefined} className={`${styles.loader} ${viewport ? styles.viewport : ''}`}>
    <span className="cds--visually-hidden" role="status">{t('Cargando', 'Loading')}</span>
    <span className={styles.mark} aria-hidden="true">
      <span className={styles.ring} />
      <span className={styles.logo} />
    </span>
  </div>
}
