'use client'

import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { useI18n } from '@/components/I18nProvider'
import { Button, ComposedModal, ModalHeader, ModalBody, ModalFooter } from '@carbon/react'
import { Add, Reset } from '@carbon/icons-react'
import styles from './PrintCatalog.module.css'

type Props = {
  search: ReactNode
  destination: ReactNode
  sort: ReactNode
  results: string
  label: string
  clearLabel: string
  count: number
  canClear: boolean
  onClear: () => void
  children: ReactNode
}

export default function PrintCatalogControls({ search, destination, sort, results, label, clearLabel, count, canClear, onClear, children }: Props) {
  const panelId = useId()
  const [open, setOpen] = useState(false)

  const { t } = useI18n()
  return <section className={styles.controls} aria-label={label}>
    <Button kind="ghost" size="sm" renderIcon={Add} aria-expanded={open}
      aria-haspopup="dialog" aria-controls={open ? panelId : undefined} onClick={() => setOpen(true)}>
      {label}{count > 0 && ` (${count})`}
    </Button>
    <div className={styles.sort}>{sort}</div>
    <p className={styles.results} role="status">{results}</p>
    <ComposedModal open={open} onClose={() => setOpen(false)} className={styles.drawer}
      aria-label={t('Filtros de láminas','Print filters')}>
      <ModalHeader title={t('Filtros de láminas','Print filters')} closeModal={() => setOpen(false)}
        iconDescription={t('Cerrar','Close')} />
      <ModalBody>
        <div id={panelId} className={styles.filters}>
          {search}
          {destination}
          {children}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button kind="secondary" renderIcon={Reset} disabled={!canClear} onClick={onClear}>{clearLabel}</Button>
        <Button kind="primary" onClick={() => setOpen(false)}>{t('Ver','View')} {results}</Button>
      </ModalFooter>
    </ComposedModal>
  </section>
}
