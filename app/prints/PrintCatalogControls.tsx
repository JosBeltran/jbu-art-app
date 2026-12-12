'use client'

import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@carbon/react'
import { Filter, Reset } from '@carbon/icons-react'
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

  return <section className={styles.controls} aria-label={label}>
    <div className={styles.search}>{search}</div>
    <div className={styles.destination}>{destination}</div>
    <div className={styles.sort}>{sort}</div>
    <div className={styles.actions}>
      <Button kind="tertiary" size="sm" renderIcon={Filter} aria-expanded={open}
        aria-controls={panelId} onClick={() => setOpen(value => !value)}>
        {label}{count > 0 && ` (${count})`}
      </Button>
      {canClear && <Button kind="ghost" size="sm" renderIcon={Reset} onClick={onClear}>{clearLabel}</Button>}
    </div>
    <p className={styles.results} role="status">{results}</p>
    <div id={panelId} className={styles.filters} hidden={!open}>{children}</div>
  </section>
}
