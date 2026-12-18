'use client'

import type { ReactNode } from 'react'
import { Accordion, AccordionItem, Button, Tile } from '@carbon/react'
import { ArrowLeft, Close, Grid, Save, ZoomFit, ZoomReset } from '@carbon/icons-react'
import styles from './WallSpace.module.css'
import atmosphere from '../PrintWall.module.css'

export function CurationLayout({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return <section className={`${atmosphere.wall} ${styles.fullPage}`}
    aria-labelledby={labelledBy} data-mobile-curation-open="true">
    {children}
  </section>
}

type HeaderProps = {
  titleId: string
  title: string
  backLabel: string
  closeLabel: string
  saveLabel: string
  onExit: () => void
  onSave?: () => void
  saveDisabled: boolean
  exitDisabled: boolean
  scene: ReactNode
  catalog: ReactNode
}

export function CurationHeader({ titleId, title, backLabel, closeLabel, saveLabel, onExit, onSave,
  saveDisabled, exitDisabled, scene, catalog }: HeaderProps) {
  return <header className={styles.pageHeader}>
    <div className={styles.pageActions}>
      <Button className={styles.backButton} kind="ghost" size="sm" renderIcon={ArrowLeft} disabled={exitDisabled} onClick={onExit}>
        {backLabel}
      </Button>
      <h1 id={titleId} className="cds--visually-hidden">{title}</h1>
    </div>
    <div className={styles.sceneSelector}>{scene}</div>
    <div className={styles.pageActions}>
      {catalog}
      {onSave && <Button kind="ghost" size="sm" hasIconOnly renderIcon={Save}
        iconDescription={saveLabel} disabled={saveDisabled} onClick={onSave} />}
      <Button kind="ghost" size="sm" hasIconOnly renderIcon={Close}
        iconDescription={closeLabel} disabled={exitDisabled} onClick={onExit} />
    </div>
  </header>
}

export function CurationPiecePanel({ label, summary, children }: { label: string; summary?: ReactNode; children: ReactNode }) {
  return <aside className={styles.pieceDock} aria-label={label}>
    <Accordion>
      <AccordionItem key={summary ? 'compact' : 'wide'} title={summary ?? label} open={!summary}>{children}</AccordionItem>
    </Accordion>
  </aside>
}

type CanvasToolsProps = {
  label: string
  children: ReactNode
  view?: {
    expanded: boolean
    zoomLabel: string
    resetLabel: string
    onExpandedChange: (expanded: boolean) => void
  }
  guides?: {
    label: string
    enabled: boolean
    disabled: boolean
    onToggle: () => void
  }
}

export function CurationCanvasTools({ label, children, view, guides }: CanvasToolsProps) {
  return <Tile className={styles.canvasTools}>
    <div className={styles.canvasToolGroup} role="group" aria-label={label}>
      {children}
      {view && <>
        <Button kind="ghost" size="sm" hasIconOnly renderIcon={ZoomFit}
          iconDescription={view.zoomLabel} disabled={view.expanded} onClick={() => view.onExpandedChange(true)} />
        <Button kind="ghost" size="sm" hasIconOnly renderIcon={ZoomReset}
          iconDescription={view.resetLabel} disabled={!view.expanded} onClick={() => view.onExpandedChange(false)} />
      </>}
      {guides && <Button kind="ghost" size="sm" hasIconOnly renderIcon={Grid}
        iconDescription={guides.label} aria-pressed={guides.enabled} disabled={guides.disabled} onClick={guides.onToggle} />}
    </div>
  </Tile>
}

export function CurationSummaryTile({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <Tile className={`${styles.summaryTile} ${className}`}>{children}</Tile>
}
