'use client'

import { useLinkStatus } from 'next/link'
import { useI18n } from '@/components/I18nProvider'
import styles from './CatalogNavigationProgress.module.css'

export default function CatalogNavigationProgress({ mobile = false }) {
  const { pending } = useLinkStatus()
  const { t } = useI18n()

  return <>
    <span role="status" className="sr-only">{pending && t('Cargando sección…', 'Loading section…')}</span>
    {pending && <span aria-hidden="true" className={mobile ? styles.mobile : styles.desktop} />}
  </>
}
