'use client'

/* eslint-disable @next/next/no-img-element -- Existing Admin thumbnails. */
import { useMemo, useState } from 'react'
import { Button, Checkbox, Modal, Search, Select, SelectItem } from '@carbon/react'
import { useI18n } from '@/components/I18nProvider'
import { organizationRecords, versionBranchIds, versionMoveIds, versionOrganizationSnapshot, versionTargetAllowed } from '@/lib/artworkVersionOrganization'
import { versionWorkbenchRequest } from '@/lib/artworkVersionClient'
import styles from './ArtworkVersionOrganizer.module.css'

export default function ArtworkVersionOrganizer({ groups, busy, perform }) {
  const { t } = useI18n()
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [move, setMove] = useState(null)
  const [mode, setMode] = useState('branch')
  const [targetRoot, setTargetRoot] = useState('')
  const [target, setTarget] = useState('')
  const [before, setBefore] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [dragged, setDragged] = useState('')
  const [hovered, setHovered] = useState('')
  const records = useMemo(() => organizationRecords(groups, groups.map(g => g.root.id)), [groups])
  const sourceGroup = move && groups.find(g => organizationRecords([g],[g.root.id]).some(row => row.id === move.id))
  const destinationGroup = groups.find(g => g.root.id === targetRoot)
  const movedIds = move ? versionMoveIds(records, move.id, mode) : []
  const targets = destinationGroup ? organizationRecords([destinationGroup],[destinationGroup.root.id]).filter(row =>
    versionTargetAllowed(records, move?.id, mode, row)) : []
  const visible = groups.filter(group => organizationRecords([group],[group.root.id]).some(row =>
    [row.title,row.title_en,row.sku].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase())))

  function start(row, operation = 'branch', destination = null) {
    setError(''); setMove(row); setMode(operation); setBefore(''); setConfirmed(false)
    setTargetRoot(destination ? groups.find(g => organizationRecords([g],[g.root.id]).some(r => r.id === destination.id))?.root.id || '' : '')
    setTarget(destination?.id || '')
  }
  function chooseRoot(value) {
    setTargetRoot(value); setBefore(''); setConfirmed(false)
    const group = groups.find(g => g.root.id === value)
    const preferred = group?.current || group?.root
    setTarget(preferred && versionTargetAllowed(records,move.id,mode,preferred) ? preferred.id : '')
  }
  async function save() {
    const source = move
    const snapshot = versionOrganizationSnapshot(organizationRecords(groups,[sourceGroup.root.id,...(destinationGroup ? [destinationGroup.root.id] : [])]))
    const result = await perform('organization', async () => {
      await versionWorkbenchRequest({ method:'PATCH',body:JSON.stringify({ id:source.id, mode,
        target:target || null, before:before || null, expected:snapshot, samePhysicalPiece:true }) })
      setMove(null)
    })
    if (result?.error) setError(({
      version_order_changed:t('La familia cambió. Cancela y actualiza las obras antes de volver a intentar.', 'The family changed. Cancel and refresh artworks before trying again.'),
      version_current_conflict:t('La selección incluye una obra vigente. Solo se pueden mover estados anteriores.', 'The selection includes a current work. Only earlier states can be moved.'),
      version_commercially_committed:t('Hay un pedido del original, propietario, reserva, reclamación, certificado o compromiso de subasta/oferta vinculado. La marca manual de vendido no bloquea por sí sola.', 'An original order, owner, reservation, claim, certificate or auction/offer commitment is linked. A manual sold label alone does not block conversion.'),
      version_edition_configuration:t('Esta ficha representa una edición física limitada, no una sola pieza. No puede convertirse en una etapa de otra pieza.', 'This record represents a limited physical edition, not a single piece. It cannot become a stage of another piece.'),
      version_artist_mismatch:t('El autor de origen y destino no coincide.', 'The source and destination authors do not match.'),
      version_root_has_children:t('La raíz tiene estados dependientes. Usa la opción de mover toda la rama.', 'The root has dependent states. Move the entire branch.'),
    })[result.error] || t('No se pudo guardar. Cancela para revisar el aviso y actualizar las obras.', 'Could not save. Cancel to review the notice and refresh artworks.'))
  }
  function drop(event, destination) {
    event.preventDefault(); setHovered('')
    const source = records.find(row => row.id === (event.dataTransfer.getData('application/x-jbu-artwork') || dragged))
    setDragged('')
    if (source && versionTargetAllowed(records,source.id,'branch',destination)) start(source,'branch',destination)
  }
  function node(row, path = new Set()) {
    if (path.has(row.id)) return null
    const nextPath = new Set([...path,row.id])
    const children = records.filter(r => r.version_parent_id === row.id)
    return <li key={row.id}>
      <div role="group" aria-label={t('Registro ','Record ')+row.sku} className={`${styles.node} ${hovered === row.id ? styles.dropTarget : ''}`}
        draggable={row.is_historical_version && !busy}
        onDragStart={event => { setDragged(row.id); event.dataTransfer.setData('application/x-jbu-artwork',row.id); event.dataTransfer.effectAllowed='move' }}
        onDragEnd={() => { setDragged(''); setHovered('') }}
        onDragOver={event => { if (dragged && versionTargetAllowed(records,dragged,'branch',row)) { event.preventDefault(); setHovered(row.id) } }}
        onDragLeave={() => setHovered('')} onDrop={event=>drop(event,row)}>
        {row.primary_image_url && <img src={row.primary_image_url} alt="" loading="lazy" />}
        <div className={styles.label}><strong>{row.title}</strong><small>{row.sku} · {row.is_historical_version
          ? t('Estado anterior','Earlier state') + (row.version_display_order ? ` · ${t('Posición','Position')} ${row.version_display_order}` : '')
          : row.version_kind==='SUCCESSOR' && !row.version_published_at ? t('Sucesora en borrador','Draft successor') : t('Obra final / vigente','Final / current artwork')}</small>
          {children.length > 0 && <small>{versionBranchIds(records,row.id).length-1} {t('estados dependientes','dependent states')}</small>}</div>
        {row.is_historical_version && <div className={styles.actions}>
          <Button size="sm" kind="tertiary" disabled={Boolean(busy)} onClick={()=>start(row)}>{t('Mover a…','Move to…')}</Button>
          <Button size="sm" kind="ghost" disabled={Boolean(busy) || !row.version_parent_id} onClick={()=>start(row,'branch')}>{t('Separar…','Separate…')}</Button>
        </div>}
      </div>
      {children.length > 0 && <ul className={styles.tree}>{children.map(child=>node(child,nextPath))}</ul>}
    </li>
  }

  return <div>
    <p className={styles.intro}>{t('Cada familia reúne estados de una misma pieza física. El árbol muestra los vínculos; la posición indica el orden público. Arrastra un estado para mover su rama o usa «Mover a…».','Each family contains stages of one physical piece. The tree shows links; position indicates public order. Drag a state to move its branch or use “Move to…”.')}</p>
    <div className={styles.toolbar}><Search id="organization-search" labelText={t('Buscar familia, estado o SKU','Search family, state or SKU')}
      placeholder={t('Buscar familia, estado o SKU','Search family, state or SKU')} value={query} onChange={e=>setQuery(e.target.value)} /></div>
    <div className={styles.families}>
      {!visible.length && <p>{t('No hay familias que coincidan.','No matching families.')}</p>}
      {visible.map(group=><details className={styles.family} key={group.root.id}>
        <summary className={styles.summary}>
          {(group.current || group.root).primary_image_url && <img src={(group.current || group.root).primary_image_url} alt="" loading="lazy" />}
          <strong>{(group.current || group.root).title}</strong><span>{group.historical.length} {t('estados','states')}</span>
          {!group.current && <span>{t('Pendiente de reasignar','Awaiting reassignment')}</span>}
        </summary>
        <div className={styles.content}>
          <div className={styles.toolbar}><Button size="sm" kind="tertiary" disabled={Boolean(busy)} onClick={()=>start(group.root,'family')}>{group.root.is_historical_version ? t('Unir esta familia…','Merge this family…') : t('Convertir en estado anterior…','Convert to earlier state…')}</Button></div>
          <ul className={styles.tree}>{node(group.root)}</ul>
        </div>
      </details>)}
    </div>
    <Modal open={Boolean(move)} modalHeading={mode==='family' ? t('Integrar estados de la misma pieza','Integrate stages of the same piece') : t('Reorganizar estado','Organize state')}
      primaryButtonText={busy ? t('Guardando…','Saving…') : t('Confirmar cambio','Confirm change')} secondaryButtonText={t('Cancelar','Cancel')}
      primaryButtonDisabled={Boolean(busy) || !confirmed || (mode==='family' && !target) || (Boolean(targetRoot) && !target)}
      onRequestClose={()=>{ if (!busy) setMove(null) }} onRequestSubmit={()=>void save()}>
      {move && <div className={styles.form}>
        {error && <p role="alert">{error}</p>}
        <p><strong>{move.title}</strong></p>
        {mode!=='family' && <Select id="organization-mode" labelText={t('Qué mover','What to move')} value={mode} disabled={Boolean(busy)} onChange={e=>{setMode(e.target.value);setTargetRoot('');setTarget('');setBefore('');setConfirmed(false)}}>
          <SelectItem value="branch" text={t('Este estado y todos sus dependientes','This state and all descendants')} />
          <SelectItem value="state" text={t('Solo este estado; sus dependientes permanecen en origen','Only this state; descendants remain in the source')} />
        </Select>}
        <Select id="organization-destination" labelText={t('Familia de destino','Destination family')} value={targetRoot} disabled={Boolean(busy)} onChange={e=>chooseRoot(e.target.value)}>
          <SelectItem value="" text={mode==='family' ? t('Selecciona una familia','Choose a family') : t('Separar: grupo pendiente de reasignar','Separate: group awaiting reassignment')} />
          {groups.filter(g=>mode!=='family' || g.root.id!==sourceGroup?.root.id).map(g=><SelectItem key={g.root.id} value={g.root.id} text={(g.current||g.root).title} />)}
        </Select>
        {destinationGroup && <>
          <Select id="organization-parent" labelText={t('Vincular bajo este registro','Attach beneath this record')} value={target} disabled={Boolean(busy)} onChange={e=>{setTarget(e.target.value);setConfirmed(false)}}>
            <SelectItem value="" text={t('Selecciona un registro','Choose a record')} />
            {targets.map(row=><SelectItem key={row.id} value={row.id} text={`${row.title} · ${row.sku}`} />)}
          </Select>
          <Select id="organization-position" labelText={t('Posición pública de los estados trasladados','Public position of transferred states')} value={before} disabled={Boolean(busy)} onChange={e=>{setBefore(e.target.value);setConfirmed(false)}}>
            <SelectItem value="" text={t('Al final de los estados anteriores','After the earlier states')} />
            {destinationGroup.historical.filter(row=>!movedIds.includes(row.id)).map(row=><SelectItem key={row.id} value={row.id} text={t('Antes de ','Before ')+row.title} />)}
          </Select>
        </>}
        <div className={styles.preview}>
          <p>{movedIds.length} {t('registros se trasladarán desde','records will move from')} <strong>{(sourceGroup?.current||sourceGroup?.root)?.title}</strong> {t('hacia','to')} <strong>{destinationGroup ? (destinationGroup.current||destinationGroup.root).title : t('un grupo pendiente de reasignar','a group awaiting reassignment')}</strong>.</p>
          {mode==='state' && <p>{t('Los estados dependientes se vincularán al padre anterior y permanecerán en la familia de origen.','Dependent states will reconnect to the previous parent and remain in the source family.')}</p>}
          {!destinationGroup?.current && <p>{t('Las fichas y prints de este grupo dejarán de verse públicamente hasta conectarlo de nuevo a una obra final pública. No se borrarán.','This group’s pages and prints will be hidden publicly until it is connected again to a public final artwork. Nothing will be deleted.')}</p>}
          {mode==='family' && <p>{t('La obra final del destino se conserva. Puedes integrar esta ficha como estado anterior aunque esté marcada Disponible, Borrador o Vendida, siempre que no tenga operaciones reales del original, propietario, reservas, reclamaciones ni certificados. Se desactiva la venta del original y se retiran las marcas de propiedad/reclamación sin operación vinculada; se conserva el estatus de catálogo. Su título recibirá la numeración histórica habitual.','The destination’s final work is retained. Integrate this record as an earlier state even when labeled Available, Draft or Sold, provided no actual original operations, owner, reservations, claims or certificates exist. Original sales are disabled and unbound ownership/claim flags are retired; catalog status is retained. Its title receives the usual historical numbering.')}</p>}
          <p>{t('Se conservan SKU, imágenes, prints, precios e historial comercial. Las etiquetas V existentes no se renumeran.','SKUs, images, prints, prices and commercial history are retained. Existing V labels are not renumbered.')}</p>
        </div>
        <Checkbox id="organization-confirm" labelText={t('Confirmo que estos estados pertenecen a la misma pieza física y revisé el resultado.','I confirm these states belong to the same physical piece and have reviewed the result.')}
          checked={confirmed} disabled={Boolean(busy)} onChange={(_, {checked})=>setConfirmed(checked)} />
      </div>}
    </Modal>
  </div>
}
