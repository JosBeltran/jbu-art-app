'use client'

import { useLinkStatus } from 'next/link'
import { useI18n } from '@/components/I18nProvider'

export default function CatalogNavigationProgress() {
  const { pending } = useLinkStatus()
  const { t } = useI18n()

  return <span role="status" className="sr-only">{pending && t('Cargando sección…', 'Loading section…')}</span>
}
