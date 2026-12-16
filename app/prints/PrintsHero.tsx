'use client'

import { useI18n } from '@/components/I18nProvider'
import { JBUPageHeader } from '@/components/jbu/JBUEditorial'

export default function PrintsHero() {
  const { t } = useI18n()
  return <JBUPageHeader compact
    label={t('JBU · Ediciones de arte', 'JBU · Art editions')}
    title={t('Impresiones artísticas', 'Fine Art Prints')}
    intro={t('Elige el material, el tamaño y el marco para tu lámina.',
      'Choose a material, size and frame for your print.')}
  />
}
