'use client'

/* eslint-disable @next/next/no-img-element -- The queue uses browser object URLs and the reference cards use admin artwork thumbnails. */
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Button, FileUploaderDropContainer, InlineLoading, InlineNotification, Search, Select, SelectItem, TextInput } from '@carbon/react'
import { ArrowDown, ArrowUp } from '@carbon/icons-react'
import { useI18n } from '@/components/I18nProvider'
import { artworkImageError, artworkVersionImageTypes, uploadArtworkImage } from '@/lib/artworkImageUpload'
import { artworkVersionGroups } from '@/lib/artworkVersionGroups'
import { versionRequest, versionWorkbenchRequest } from '@/lib/artworkVersionClient'
import { cleanArtworkVersionTitle } from '@/lib/artworkVersionTitle'
import styles from '../ArtworkWorkbench.module.css'
import ArtworkVersionOrganizer from './ArtworkVersionOrganizer'
import organizationStyles from './ArtworkVersionOrganizer.module.css'

function Thumbnail({ src, alt = '' }) {
  return src ? <img className={styles.thumbnail} src={src} alt={alt} loading="lazy" /> : <span className={styles.thumbnail} aria-hidden />
}

export default function ArtworkVersionWorkbench() {
  const { t } = useI18n()
  const [organizing, setOrganizing] = useState(false)
  const [files, setFiles] = useState([])
  const [fileId, setFileId] = useState('')
  const [inventory, setInventory] = useState(null)
  const artworks = inventory?.artworks
  const canOrder = inventory?.canOrder
  const [rootId, setRootId] = useState('')
  const [query, setQuery] = useState('')
  const [title, setTitle] = useState('')
  const [beforeId, setBeforeId] = useState('')
  const [ordered, setOrdered] = useState(null)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState(null)
  const pending = useRef(false)
  const urls = useRef(new Set())
  const detail = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    const objectUrls = urls.current
    versionWorkbenchRequest({ signal: controller.signal }).then(setInventory)
      .catch(error => { if (!controller.signal.aborted) setNotice({ error: error.message }) })
    return () => {
      controller.abort()
      for (const url of objectUrls) URL.revokeObjectURL(url)
      objectUrls.clear()
    }
  }, [])

  const groups = useMemo(() => artworkVersionGroups(artworks || []), [artworks])
  const selected = groups.find(group => group.root.id === rootId)
  const file = files.find(row => row.id === fileId)
  const historical = selected?.historical || []
  const displayed = ordered ? ordered.map(id => historical.find(row => row.id === id)).filter(Boolean) : historical
  const visible = groups.filter(group => [group.root, group.current, ...group.historical].some(row =>
    row && [row.title, row.title_en, row.sku].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase())))

  function addFiles(event, data) {
    // Carbon reports accepted files through onAddFiles. Its input allows selecting several at once.
    const added = data?.addedFiles || Array.from(event.target.files || [])
    const valid = []
    const rejected = []
    for (const file of added) {
      if (artworkImageError(file, true) || !file.size) {
        rejected.push(file.name)
        continue
      }
      const preview = URL.createObjectURL(file)
      urls.current.add(preview)
      valid.push({ id: crypto.randomUUID(), file, preview })
    }
    setFiles(previous => [...previous, ...valid])
    if (!fileId && valid[0]) setFileId(valid[0].id)
    setNotice(rejected.length ? { rejected } : null)
  }

  function removeFile(row) {
    URL.revokeObjectURL(row.preview)
    urls.current.delete(row.preview)
    const remaining = files.filter(candidate => candidate.id !== row.id)
    setFiles(remaining)
    if (row.id === fileId) setFileId(remaining[0]?.id || '')
  }

  function openGroup(group) {
    setRootId(group.root.id)
    setTitle(cleanArtworkVersionTitle((group.current || group.root).title).slice(0, 200))
    setBeforeId('')
    setOrdered(null)
    requestAnimationFrame(() => {
      if (detail.current) {
        detail.current.scrollTop = 0
        detail.current.focus()
      }
    })
  }

  function move(index, step) {
    const ids = displayed.map(row => row.id)
    const next = index + step
    const [id] = ids.splice(index, 1)
    ids.splice(next, 0, id)
    setOrdered(ids)
  }

  async function perform(operation, action) {
    if (pending.current) return
    pending.current = true
    setBusy(operation)
    setNotice(null)
    try {
      await action()
      setNotice({ success: operation })
      try {
        setInventory(await versionWorkbenchRequest())
        setOrdered(null)
        setBeforeId('')
      } catch {
        setNotice({ success: operation, refreshFailed: true })
      }
      return { success:true }
    } catch (error) {
      setNotice({ error: error.message, reference: error.reference })
      return { error:error.message }
    } finally {
      setBusy('')
      pending.current = false
    }
  }

  function assign(event) {
    event.preventDefault()
    if (!file || !selected?.current || !title.trim() || ordered || notice?.refreshFailed) return
    void perform('assign', async () => {
      const image = file.uploaded || await uploadArtworkImage(file.file, {
        pathPrefix: 'artwork-images/versions', strictImageTypes: true,
      })
      setFiles(previous => previous.map(row => row.id === file.id ? { ...row, uploaded: image } : row))
      await versionRequest(selected.current.id, {
        method: 'POST', body: JSON.stringify({
          versionId: file.id, kind: 'SNAPSHOT', title, image,
          ...(canOrder ? { beforeVersionId: beforeId || null } : {}),
        }),
      })
      removeFile(file)
    })
  }

  function saveOrder() {
    void perform('order', () => versionRequest(rootId, {
      method: 'PATCH', body: JSON.stringify({
        action: 'reorder', expected: historical.map(row => row.id), ordered,
      }),
    }))
  }

  async function refresh() {
    if (pending.current) return
    pending.current = true
    setBusy('refresh')
    try {
      setInventory(await versionWorkbenchRequest())
      setOrdered(null)
      setBeforeId('')
      setNotice(null)
    } catch (error) {
      setNotice({ error: error.message })
    } finally {
      pending.current = false
      setBusy('')
    }
  }

  const errorText = ({
    version_order_changed: t('Otro cambio actualizó las versiones. Recarga la lista y vuelve a elegir la posición.', 'Another change updated the versions. Refresh the list and choose the position again.'),
    version_id_conflict: t('Ya se guardó una versión con esta foto y otros datos. Revisa la obra antes de volver a asignarla.', 'A version was already saved with this photo and different details. Check the artwork before assigning it again.'),
    version_function_missing: t('Falta aplicar la migración del orden de versiones.', 'Apply the artwork version ordering migration.'),
    version_cycle: t('El destino está dentro de la rama seleccionada. Elige otro registro.', 'The destination is inside the selected branch. Choose another record.'),
    version_current_conflict: t('Esta rama contiene una obra vigente. Mueve solo estados anteriores o revisa la unión de familias.', 'This branch contains a current work. Move earlier states only or review a family merge.'),
    version_commercially_committed: t('La ficha tiene un pedido del original, propietario, reserva, reclamación, certificado o compromiso de subasta/oferta vinculado. Estar marcada vendida manualmente no bloquea por sí solo.', 'The record has a linked original order, owner, reservation, claim, certificate or auction/offer commitment. A manual sold label alone does not block conversion.'),
    version_edition_configuration: t('Una edición física limitada no puede convertirse en etapa de otra pieza.', 'A limited physical edition cannot become a stage of another piece.'),
    version_artist_mismatch: t('Las obras no tienen el mismo autor. Revisa la pertenencia antes de conectarlas.', 'The artworks do not have the same author. Check membership before connecting them.'),
    version_root_has_children: t('Para sacar la raíz, mueve toda su rama. Sus dependientes no pueden quedar sin un origen definido.', 'Move the entire branch to extract the root. Descendants need a defined source.'),
    forbidden: t('Se requiere acceso de administrador.', 'Administrator access is required.'),
    unauthorized: t('Vuelve a iniciar sesión.', 'Sign in again.'),
  })[notice?.error] || t('No se pudo completar la operación. Puedes volver a intentarlo.', 'The operation could not be completed. You can try again.')

  return <div className={styles.page}>
    <header className={styles.heading}>
      <Link href="/admin/artworks">{t('Inventario de obras', 'Artwork inventory')}</Link>
      <h1>{t('Asignar fotos a versiones', 'Assign photos to versions')}</h1>
      <p>{t('Selecciona una foto y una obra. Guarda la foto como otra etapa de esa obra.', 'Select a photo and an artwork. Save the photo as another stage of that artwork.')}</p>
    </header>
    {notice?.error && <InlineNotification kind="error" lowContrast title={t('Revisa la operación', 'Check the operation')}
      subtitle={[errorText, notice.reference].filter(Boolean).join(' · ')} onClose={()=>setNotice(null)} />}
    {notice?.rejected && <InlineNotification kind="warning" lowContrast
      title={t('Usa imágenes JPG, PNG o WebP de hasta 25 MB.', 'Use JPG, PNG or WebP images up to 25 MB.')}
      subtitle={notice.rejected.join(', ')} onClose={()=>setNotice(null)} />}
    {notice?.success && <InlineNotification kind="success" lowContrast
      title={notice.success === 'organization' ? t('Familia reorganizada', 'Family organized') : notice.success === 'assign' ? t('Versión anterior guardada', 'Earlier version saved') : t('Orden guardado', 'Order saved')}
      subtitle={notice.refreshFailed ? t('Actualiza las obras para ver el resultado.', 'Refresh the artwork list to see the result.') : undefined}
      onClose={()=>setNotice(null)} />}
    {inventory && !canOrder && <InlineNotification kind="warning" lowContrast hideCloseButton
      title={t('Falta aplicar la migración de versiones', 'Artwork version migration pending')}
      subtitle={t('Puedes asignar fotos. Elegir la posición y reordenar las versiones requiere la migración.', 'You can assign photos. Choosing a position and reordering versions requires the migration.')} />}
    <div className={styles.actions}>
      <Button kind={organizing ? 'secondary' : 'primary'} disabled={Boolean(busy) || Boolean(ordered)} onClick={()=>setOrganizing(!organizing)}>
        {organizing ? t('Volver a asignar fotos', 'Back to photo assignment') : t('Organizar familias · ampliar área', 'Organize families · expand area')}
      </Button>
      <span>{t('Las fotos pendientes se conservan al cambiar de vista.', 'Pending photos are retained when switching views.')}</span>
    </div>
    <div className={`${styles.split} ${organizing ? organizationStyles.expanded : ''}`}>
      <section className={styles.pane} aria-labelledby="version-photos-heading">
        <header className={styles.paneHeader}>
          <h2 id="version-photos-heading">{t('Fotos por asignar', 'Photos to assign')} · {files.length}</h2>
          <FileUploaderDropContainer name="version-photos" multiple accept={artworkVersionImageTypes} disabled={Boolean(busy)}
            labelText={t('Arrastra fotos o selecciónalas', 'Drop photos or select them')} onAddFiles={addFiles} />
        </header>
        <div className={styles.scroll}>
          {!files.length && <p>{t('Agrega una o varias fotos para empezar.', 'Add one or more photos to get started.')}</p>}
          <ul className={styles.photos}>
            {files.map(row => <li key={row.id}>
              <button type="button" className={styles.card} aria-pressed={row.id === fileId} disabled={Boolean(busy)}
                onClick={()=>setFileId(row.id)}>
                <Thumbnail src={row.preview} /><span>{row.file.name}</span>
              </button>
              <Button kind="ghost" size="sm" disabled={Boolean(busy)} onClick={()=>removeFile(row)}>
                {t('Quitar', 'Remove')}
              </Button>
            </li>)}
          </ul>
        </div>
      </section>
      <section className={`${styles.pane} ${organizing ? organizationStyles.fullPane : ''}`} aria-labelledby="version-artworks-heading">
        <header className={styles.paneHeader}>
          <h2 id="version-artworks-heading">{organizing ? t('Organizar evolución de la obra', 'Organize artwork evolution') : selected ? (selected.current || selected.root).title : t('Obras y versiones', 'Artworks and versions')}</h2>
          {!organizing && (selected
            ? <Button kind="ghost" size="sm" disabled={Boolean(busy) || Boolean(ordered)}
                onClick={()=>setRootId('')}>{t('Volver a obras', 'Back to artworks')}</Button>
            : <Search id="version-artworks-search" labelText={t('Buscar obra o SKU', 'Search artwork or SKU')}
                placeholder={t('Buscar obra o SKU', 'Search artwork or SKU')} value={query} onChange={event=>setQuery(event.target.value)} />)}
        </header>
        <div className={styles.scroll} ref={detail} tabIndex={-1}>
          {!artworks && !notice?.error && <InlineLoading description={t('Cargando obras…', 'Loading artworks…')} />}
          {(notice?.refreshFailed || notice?.error === 'version_order_changed' || (!artworks && notice?.error)) &&
            <Button size="sm" kind="secondary" disabled={Boolean(busy)} onClick={()=>void refresh()}>{t('Actualizar obras', 'Refresh artworks')}</Button>}
          {organizing && artworks && <ArtworkVersionOrganizer groups={groups} busy={busy || (notice?.refreshFailed ? 'refresh' : '')} perform={perform} />}
          {!organizing && !selected && artworks && <ul className={styles.records}>
            {!visible.length && <li>{t('No hay obras que coincidan.', 'No artworks match.')}</li>}
            {visible.map(group => {
              const artwork = group.current || group.root
              return <li key={group.root.id}>
                <button type="button" className={styles.group} disabled={Boolean(busy)} onClick={()=>openGroup(group)}>
                  <span className={styles.groupImages}><Thumbnail src={artwork.primary_image_url} />
                    {group.historical.slice(0, 2).map(row => <Thumbnail key={row.id} src={row.primary_image_url} />)}
                  </span>
                  <span><strong>{artwork.title}</strong><small>{artwork.sku} · {group.historical.length} {t('versiones anteriores', 'earlier versions')}</small></span>
                </button>
              </li>
            })}
          </ul>}
          {!organizing && selected && <div className={styles.detail}>
            {selected.current && <div className={styles.record}>
              <Thumbnail src={selected.current.primary_image_url} />
              <div><strong>{t('Ficha vigente', 'Current record')}</strong><br />
                <Link href={'/admin/artworks/' + selected.current.id + '/edit#artwork-versions'}>{selected.current.title}</Link>
              </div>
            </div>}
            {!selected.current && <p>{t('Esta familia no tiene una ficha vigente para recibir una nueva foto.', 'This family has no current record to receive a new photo.')}</p>}
            {selected.current && <form className={styles.detail} onSubmit={assign}>
              <h3>{t('Guardar versión anterior', 'Save earlier version')}</h3>
              {file ? <div className={styles.record}><Thumbnail src={file.preview} /><strong>{file.file.name}</strong></div>
                : <p>{t('Selecciona una foto de la bandeja.', 'Select a photo from the queue.')}</p>}
              <TextInput id="assigned-version-title" labelText={t('Título de esta etapa', 'Stage title')} value={title} maxLength={200}
                required disabled={Boolean(busy)} onChange={event=>setTitle(event.target.value)} />
              <Select id="assigned-version-position" labelText={t('Posición entre las versiones anteriores', 'Position among earlier versions')}
                value={beforeId} disabled={Boolean(busy) || Boolean(ordered) || !canOrder} onChange={event=>setBeforeId(event.target.value)}>
                <SelectItem value="" text={t('Al final de la lista', 'At the end of the list')} />
                {historical.map(row=><SelectItem key={row.id} value={row.id} text={t('Antes de ', 'Before ') + row.title} />)}
              </Select>
              {ordered && <p>{t('Guarda o descarta los cambios de orden antes de asignar la foto.', 'Save or discard the order changes before assigning the photo.')}</p>}
              <Button type="submit" size="sm" disabled={!file || !title.trim() || Boolean(busy) || Boolean(ordered) || notice?.refreshFailed}>
                {busy === 'assign' ? t('Guardando…', 'Saving…') : t('Asignar foto', 'Assign photo')}
              </Button>
            </form>}
            <h3>{t('Versiones anteriores', 'Earlier versions')}</h3>
            {!historical.length && <p>{t('Aún no hay versiones anteriores.', 'There are no earlier versions yet.')}</p>}
            <ol className={styles.records}>
              {displayed.map((row, index) => <li className={styles.record} key={row.id}>
                <Thumbnail src={row.primary_image_url} />
                <div className={styles.recordTitle}><Link href={'/admin/artworks/' + row.id + '/edit#artwork-versions'}>{row.title}</Link>
                  <small>{t('Posición', 'Position')} {index + 1}</small></div>
                <Button size="sm" kind="ghost" hasIconOnly renderIcon={ArrowUp} iconDescription={t('Subir versión', 'Move version up')}
                  disabled={index === 0 || !canOrder || Boolean(busy)} onClick={()=>move(index, -1)} />
                <Button size="sm" kind="ghost" hasIconOnly renderIcon={ArrowDown} iconDescription={t('Bajar versión', 'Move version down')}
                  disabled={index === displayed.length - 1 || !canOrder || Boolean(busy)} onClick={()=>move(index, 1)} />
              </li>)}
            </ol>
            {ordered && <div className={styles.actions}>
              <Button size="sm" disabled={Boolean(busy) || notice?.refreshFailed} onClick={saveOrder}>{t('Guardar orden', 'Save order')}</Button>
              <Button size="sm" kind="ghost" disabled={Boolean(busy)} onClick={()=>setOrdered(null)}>{t('Descartar cambios de orden', 'Discard order changes')}</Button>
            </div>}
            {selected.drafts.map(row => <div className={styles.record} key={row.id}>
              <Thumbnail src={row.primary_image_url} />
              <Link href={'/admin/artworks/' + row.id + '/edit#artwork-versions'}>{row.title}</Link> · {t('Sucesora en borrador', 'Draft successor')}
            </div>)}
          </div>}
        </div>
      </section>
    </div>
  </div>
}
