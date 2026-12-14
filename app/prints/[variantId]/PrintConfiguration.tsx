'use client'

import type { ReactNode } from 'react'
import { Accordion, AccordionItem, Select, SelectItem, ToastNotification } from '@carbon/react'
import styles from './CommercialPresentations.module.css'

type ConfigurationProps = {
  name: string
  price: string
  summary: string
  children: ReactNode
}

export function PrintConfiguration({ name, price, summary, children }: ConfigurationProps) {
  return (
    <Accordion className={styles.wallDock}>
      <AccordionItem title={
        <span className={styles.wallToggleText}>
          <span className={styles.productName}>{name}</span>
          <strong aria-live="polite">{price}</strong>
          {summary && <span className={styles.configurationSummary} title={summary}>{summary}</span>}
        </span>
      }>
        {children}
      </AccordionItem>
    </Accordion>
  )
}

export function PrintCartToast({ kind, title, closeLabel, onClose }: {
  kind: 'success' | 'error'
  title: string
  closeLabel: string
  onClose: () => void
}) {
  return <ToastNotification className={styles.cartToast} kind={kind} title={title}
    timeout={5000} aria-label={closeLabel} statusIconDescription={title} onClose={onClose} />
}


type PrintOption = { value: string; label: string }

export function PrintOptionField({ id, label, value, options, placeholder, onChange }: {
  id: string
  label: string
  value: string
  options: PrintOption[]
  placeholder: string
  onChange: (value: string) => void
}) {
  if (options.length === 1 && options[0].value === value) {
    return <div className={styles.fixedChoice}>
      <span>{label}</span>
      <span>{options[0].label}</span>
    </div>
  }

  return <Select id={id} size="sm" labelText={label} value={value}
    onChange={event => onChange(event.target.value)}>
    {!value && <SelectItem value="" disabled text={placeholder} />}
    {options.map(option => <SelectItem key={option.value} value={option.value} text={option.label} />)}
  </Select>
}
