'use client'

import { refreshPublicPrints } from '@/lib/authHeaders'
import { useState, useEffect, use } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import ImageUploader from '../../components/ImageUploader'
import VideoUploader from '../../components/VideoUploader'
import CreateSeriesModal from '@/components/CreateSeriesModal'
import PhysicalEditionManager from '@/components/admin/PhysicalEditionManager'
import ArtworkVersionManager from '@/components/admin/ArtworkVersionManager'
import ShippingPolicyField from '@/components/admin/ShippingPolicyField'
import ShippingCountriesField from '@/components/admin/ShippingCountriesField'
import PrintAssetGenerator from '@/components/admin/PrintAssetGenerator'
import ProvenanceManager from '@/components/admin/ProvenanceManager'
import CertificateOwnershipPanel from '@/components/admin/CertificateOwnershipPanel'
import EnumSelect from '@/components/ui/EnumSelect'
import Link from 'next/link'
import { inventoryReturnPath } from '@/lib/adminArtworkInventory'
import { useI18n } from '@/components/I18nProvider'

import {
  TextInput,
  Select,
  SelectItem,
  Toggle,
  Button,
  InlineNotification,
  InlineLoading,
  TextArea,
  RadioButtonGroup,
  RadioButton,
  Tag
} from '@carbon/react'
import { ArrowLeft, Save, TrashCan, Add, ArrowUp, ArrowDown, StarFilled, Video, Image as ImageIcon, Draggable } from '@carbon/icons-react'
import styles from './EditArtwork.module.css'
import ArtworkIdentityFields from '@/components/admin/ArtworkIdentityFields'
import { artworkKind, artworkIdentityPayload } from '@/lib/artworkIdentity'

interface AdditionalImage {
  id?: string // Si ya existe en la BD
  image_url: string
  display_order: number
  caption: string
  media_type?: 'image' | 'video'
  poster_url?: string | null
  alt_text?: string | null
  isNew?: boolean
  is_print_image?: boolean
  isDeleted?: boolean
}

export default function EditArtworkPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ inventory?: string | string[] }>
}) {
  const resolvedParams = use(params)
  const id = resolvedParams?.id
  const returnPath = inventoryReturnPath(use(searchParams).inventory)

  const router = useRouter()
  const { t } = useI18n()

  const [loading, setLoading] = useState(true)
  const [versionFlags, setVersionFlags] = useState({ historical: false, draft: false })
  const [catalogSaveRevision, setCatalogSaveRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [offersColumn, setOffersColumn] = useState(false)
  const [deliveryColumn, setDeliveryColumn] = useState(false)
  const [priceModeColumn, setPriceModeColumn] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  const [seriesList, setSeriesList] = useState<{ id: string; title: string; editorial_status?: string | null; auto_launch?: boolean | null; launch_date?: string | null }[]>([])
  const [isSeriesModalOpen, setIsSeriesModalOpen] = useState(false)

  // Estado para imágenes adicionales
  const [additionalImages, setAdditionalImages] = useState<AdditionalImage[]>([])
  const [introVideoId, setIntroVideoId] = useState<string>('')

  const [formData, setFormData] = useState({
    title: '',
    artwork_kind: 'PAINTING',
    artist_profile_id: '',
    sku: '',
    series: 'DECO',
    series_id: '',
    medium: '',
    year: new Date().getFullYear(),
    dimensions: '',
    primary_image_url: '',
    description: '',
    title_en: '',
    description_en: '',
    medium_en: '',
    technique_en: '',
    status: 'DRAFT',
    featured: false,

    base_price_mxn: '',
    allowed_shipping_countries: null as string[] | null,
    calculated_price_mxn: '',
    current_tier: 0,
    tier_multiplier: 1.0,
    price_display_mode: 'SHOW_PRICE',
    delivery_category: '',

    is_for_resale: false,
    resale_price_mxn: '',
    resale_checkout_url: '',

    availability_status: '',
    ownership_status: 'AVAILABLE',
    current_owner_id: '',
    pending_owner_id: '',
    claim_token: '',
    claim_notes: '',
    certificate_hash: '',
    certificate_issued_at: '',

    allows_prints: false,
    accepts_offers: false,
    print_type: 'OPEN',
    print_edition_size: '',
    prints_sold: 0,
    print_price_mxn: ''
  })

  useEffect(() => {
    if (!id) return

    const fetchArtworkAndSeries = async () => {
      setLoading(true)

      const { data: seriesData } = await supabase
        .from('series')
        .select('*')
        .order('title', { ascending: true })

      if (seriesData && seriesData.length > 0) {
        setSeriesList(seriesData)
      } else {
        setSeriesList([
          { id: '1', title: 'DECO' },
          { id: '2', title: 'FLOW' },
          { id: '3', title: 'ORBITALS' },
          { id: '4', title: 'ART TOYS' },
          { id: '5', title: 'EDICIÓN ESPECIAL' }
        ])
      }

      // Obtener la obra
      const { data: artwork, error } = await supabase
        .from('artworks')
        .select('*')
        .eq('id', id)
        .single()

      // Obtener las imágenes adicionales de la obra
      const { data: imagesData } = await supabase
        .from('artwork_images')
        .select('*')
        .eq('artwork_id', id)
        .order('display_order', { ascending: true })

      if (imagesData) {
        setAdditionalImages(imagesData)
      }

      if (error || !artwork) {
        setErrorMsg(t('No se encontró la obra especificada.', 'Artwork not found.'))
      } else {
        setIntroVideoId(artwork.intro_video_id ? String(artwork.intro_video_id) : '')
        setOffersColumn(Object.prototype.hasOwnProperty.call(artwork, 'accepts_offers'))
        setPriceModeColumn(Object.prototype.hasOwnProperty.call(artwork, 'price_display_mode'))
        setDeliveryColumn(Object.prototype.hasOwnProperty.call(artwork, 'delivery_category'))
        setVersionFlags({ historical: artwork.is_historical_version === true, draft: artwork.version_kind === 'SUCCESSOR' && !artwork.version_published_at })
        setFormData({
          title: artwork.title || '',
          artwork_kind: artworkKind(artwork.artwork_kind),
          artist_profile_id: artwork.artist_profile_id || '',
          sku: artwork.sku || '',
          series: artwork.series || 'DECO',
          series_id: artwork.series_id || '',
          medium: artwork.medium || '',
          year: artwork.year || new Date().getFullYear(),
          dimensions: artwork.dimensions || '',
          primary_image_url: artwork.primary_image_url || '',
          description: artwork.description || '',
          title_en: artwork.title_en || '',
          description_en: artwork.description_en || '',
          medium_en: artwork.medium_en || '',
          technique_en: artwork.technique_en || '',
          status: artwork.status ? artwork.status.toUpperCase() : 'DRAFT',
          featured: artwork.featured ?? false,

          base_price_mxn: artwork.base_price_mxn ?? '',
          allowed_shipping_countries: artwork.allowed_shipping_countries ?? null,
          calculated_price_mxn: artwork.calculated_price_mxn ?? '',
          current_tier: artwork.current_tier ?? 0,
          tier_multiplier: artwork.tier_multiplier ?? 1.0,
          price_display_mode: artwork.price_display_mode || 'SHOW_PRICE',
          delivery_category: artwork.delivery_category || '',

          is_for_resale: artwork.is_for_resale ?? false,
          resale_price_mxn: artwork.resale_price_mxn ?? '',
          resale_checkout_url: artwork.resale_checkout_url || '',

          availability_status: artwork.availability_status ? artwork.availability_status.toUpperCase() : '',
          ownership_status: artwork.ownership_status ? artwork.ownership_status.toUpperCase() : 'AVAILABLE',
          current_owner_id: artwork.current_owner_id || '',
          pending_owner_id: artwork.pending_owner_id || '',
          claim_token: artwork.claim_token || '',
          claim_notes: artwork.claim_notes || '',
          certificate_hash: artwork.certificate_hash || '',
          certificate_issued_at: artwork.certificate_issued_at ? new Date(artwork.certificate_issued_at).toISOString().slice(0, 16) : '',

          allows_prints: artwork.allows_prints ?? false,
          accepts_offers: artwork.accepts_offers === true,
          print_type: artwork.print_type || 'OPEN',
          print_edition_size: artwork.print_edition_size ?? '',
          prints_sold: artwork.prints_sold ?? 0,
          print_price_mxn: artwork.print_price_mxn ?? ''
        })
      }

      setLoading(false)
    }

    fetchArtworkAndSeries()
  }, [id, router])

  const handleSeriesCreated = (newSeries: { id: string; title: string }) => {
    const formattedTitle = newSeries.title.toUpperCase()
    setSeriesList((prev) =>
      [...prev, { id: newSeries.id, title: formattedTitle }].sort((a, b) =>
        a.title.localeCompare(b.title)
      )
    )
    setFormData((prev) => ({ ...prev, series: formattedTitle, series_id: newSeries.id }))
  }

  // Una obra vendida/reclamada/verificada no debe volver a AVAILABLE por edición manual.
  const handleOwnershipChange = (e: any) => {
    const next = String(e?.target?.value || '').toUpperCase()
    const prev = String(formData.ownership_status || '').toUpperCase()
    if (next === 'AVAILABLE' && ['SOLD', 'CLAIMED', 'VERIFIED', 'CLAIM_PENDING'].includes(prev)) {
      const ok = window.confirm(t(
        'Esta obra está vendida o en proceso de certificado. Cambiar su propiedad a AVAILABLE no la hará comprable (la disponibilidad de venta manda), pero puede romper el ciclo del certificado. ¿Continuar?',
        'This artwork is sold or in a certificate process. Setting ownership to AVAILABLE will not make it purchasable (sale availability governs), but it can break the certificate lifecycle. Continue?'
      ))
      if (!ok) return
    }
    handleChange(e)
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const target = e.target as HTMLInputElement
    const { name, value, type, checked } = target
    setFormData((prev) => {
      const next = { ...prev, [name]: type === 'checkbox' ? checked : value }
      // Mantener series_id sincronizado con el nombre de la serie elegida
      if (name === 'series') {
        const match = seriesList.find((s) => s.title.toUpperCase() === String(value).toUpperCase())
        next.series_id = match && /^[0-9a-f-]{36}$/i.test(match.id) ? match.id : ''
      }
      return next
    })
  }

  const getFormattedImageUrl = (url: string) => {
    if (!url) return ''
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) {
      return url
    }
    return `/${url}`
  }

  // Manejo de Imágenes Adicionales
  const handleAddAdditionalImage = (mediaType: 'image' | 'video' = 'image') => {
    setAdditionalImages((prev) => [
      ...prev,
      {
        image_url: '',
        display_order: prev.length,
        caption: '',
        media_type: mediaType,
        is_print_image: false,
        isNew: true
      }
    ])
  }

  // Reordenar: el índice visible define display_order al guardar.
  const moveMedia = (from: number, to: number) => {
    setAdditionalImages((prev) => {
      if (to < 0 || to >= prev.length || from === to) return prev
      const next = [...prev]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item)
      return next
    })
  }
  const visibleNeighbor = (index: number, dir: number) => {
    let i = index + dir
    while (i >= 0 && i < additionalImages.length && additionalImages[i].isDeleted) i += dir
    return i
  }
  const [dragIndex, setDragIndex] = useState<number | null>(null)

  // Hacer principal: intercambia esta imagen con la principal actual (que pasa a la galería).
  const makePrimary = (index: number) => {
    const target = additionalImages[index]
    if (!target || target.media_type === 'video' || !target.image_url) return
    const previousPrimary = formData.primary_image_url
    setFormData((prev) => ({ ...prev, primary_image_url: target.image_url }))
    setAdditionalImages((prev) => prev.map((img, i) => (i === index
      ? (previousPrimary ? { ...img, image_url: previousPrimary } : { ...img, isDeleted: true })
      : img)).filter((img) => !(img.isDeleted && !img.id)))
  }

  const handleUpdateAdditionalImage = (index: number, field: string, value: any) => {
    setAdditionalImages((prev) => {
      const updated = [...prev]
      updated[index] = { ...updated[index], [field]: value }
      return updated
    })
  }

  const handleRemoveAdditionalImage = (index: number) => {
    setAdditionalImages((prev) => {
      const target = prev[index]
      if (target.id) {
        // Si ya existe en BD, lo marcamos para eliminar
        return prev.map((img, i) => (i === index ? { ...img, isDeleted: true } : img))
      } else {
        // Si era nuevo y no se ha guardado, lo removemos del arreglo directamente
        return prev.filter((_, i) => i !== index)
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setErrorMsg('')
    setSuccessMsg('')

    let identity
    try { identity = artworkIdentityPayload(formData.artwork_kind, formData.artist_profile_id) }
    catch (error) {
      setErrorMsg(error instanceof Error ? error.message : t('Identificación inválida', 'Invalid artwork identity'))
      setSaving(false)
      return
    }
    const updatePayload = {
      ...identity,
      title: formData.title.trim(),
      sku: formData.sku.trim(),
      series: formData.series,
      series_id: formData.series_id || null,
      medium: formData.medium.trim(),
      year: Number(formData.year),
      dimensions: formData.dimensions.trim(),
      primary_image_url: formData.primary_image_url,
      description: formData.description.trim(),
      title_en: formData.title_en.trim() || null,
      description_en: formData.description_en.trim() || null,
      medium_en: formData.medium_en.trim() || null,
      technique_en: formData.technique_en.trim() || null,
      status: formData.status,
      featured: formData.featured,

      base_price_mxn: formData.base_price_mxn !== '' ? Number(formData.base_price_mxn) : 0,
      calculated_price_mxn: formData.calculated_price_mxn !== '' ? Number(formData.calculated_price_mxn) : (formData.base_price_mxn !== '' ? Number(formData.base_price_mxn) : 0),
      current_tier: Number(formData.current_tier),
      tier_multiplier: Number(formData.tier_multiplier),

      is_for_resale: formData.is_for_resale,
      resale_price_mxn: formData.resale_price_mxn !== '' ? Number(formData.resale_price_mxn) : null,
      resale_checkout_url: formData.resale_checkout_url.trim() || null,

      ...(formData.availability_status ? { availability_status: formData.availability_status } : {}),
      ownership_status: formData.ownership_status || 'AVAILABLE',
      current_owner_id: formData.current_owner_id.trim() || null,
      pending_owner_id: formData.pending_owner_id.trim() || null,
      claim_token: formData.claim_token.trim() || null,
      claim_notes: formData.claim_notes.trim() || null,
      certificate_hash: formData.certificate_hash.trim() || null,
      certificate_issued_at: formData.certificate_issued_at ? new Date(formData.certificate_issued_at).toISOString() : null,

      allowed_shipping_countries: formData.allowed_shipping_countries,
      allows_prints: formData.allows_prints,
      ...(offersColumn ? { accepts_offers: formData.accepts_offers } : {}),
      ...(priceModeColumn ? { price_display_mode: formData.price_display_mode } : {}),
      ...(deliveryColumn ? { delivery_category: formData.delivery_category || null } : {}),
      print_type: formData.print_type,
      print_edition_size: formData.print_edition_size !== '' ? Number(formData.print_edition_size) : null,
      prints_sold: Number(formData.prints_sold),
      print_price_mxn: formData.print_price_mxn !== '' ? Number(formData.print_price_mxn) : null,

      updated_at: new Date().toISOString()
    }

    // 1. Actualizar la obra principal
    const { data: savedArtwork, error: artworkError } = await supabase
      .from('artworks')
      .update(updatePayload)
      .eq('id', id)
      .select('id, artwork_kind, artist_profile_id')
      .single()

    if (artworkError || !savedArtwork || savedArtwork.artwork_kind !== identity.artwork_kind || savedArtwork.artist_profile_id !== identity.artist_profile_id) {
      setErrorMsg(t('Error al actualizar obra: ', 'Error updating artwork: ') + (artworkError?.message || t('No se confirmó el guardado.', 'Save could not be confirmed.')))
      setSaving(false)
      return
    }

    setCatalogSaveRevision(previous => previous + 1)

    // 2. Procesar imágenes adicionales (crear, actualizar, eliminar)
    const mediaErrors: string[] = []
    let order = 0
    for (const img of additionalImages) {
      if (img.isDeleted) {
        if (img.id) {
          const { error } = await supabase.from('artwork_images').delete().eq('id', img.id)
          if (error) mediaErrors.push(error.message)
        }
        continue
      }
      if (!img.image_url) continue
      const base = { image_url: img.image_url, display_order: order++, caption: img.caption || null }
      const full = { ...base, media_type: img.media_type || 'image', poster_url: img.poster_url || null, alt_text: img.alt_text || null, is_print_image: img.media_type === 'video' ? false : img.is_print_image === true }
      const write = (payload: any) => img.id
        ? supabase.from('artwork_images').update(payload).eq('id', img.id)
        : supabase.from('artwork_images').insert({ artwork_id: id, ...payload })
      let { error } = await write(full)
      // Si la migración de medios aún no se ejecuta, guarda las imágenes con los campos originales.
      if (error && /media_type|poster_url|alt_text|column/i.test(error.message) && full.media_type === 'image') {
        ({ error } = await write(base))
      }
      if (error) mediaErrors.push(error.message)
    }
    // 3. Video de introducción: solo un video guardado de esta obra; si se eliminó, queda sin intro.
    const introStillExists = introVideoId && additionalImages.some(img => !img.isDeleted && img.id && String(img.id) === introVideoId && img.media_type === 'video')
    const nextIntro = introStillExists ? introVideoId : null
    const { error: introError } = await supabase.from('artworks').update({ intro_video_id: nextIntro }).eq('id', id)
    if (introError && !/intro_video_id|column/i.test(introError.message)) mediaErrors.push(introError.message)
    if (introError && /intro_video_id|column/i.test(introError.message) && introVideoId) {
      mediaErrors.push(t('Falta activar el video de introducción en la base de datos.', 'The intro video still needs to be enabled in the database.'))
    }
    if (!introStillExists) setIntroVideoId('')

    try { await refreshPublicPrints() }
    catch { mediaErrors.push(t('No se pudo actualizar la caché pública de prints.', 'The public print cache could not be refreshed.')) }
    if (mediaErrors.length) {
      setErrorMsg(t('La obra se guardó, pero algunos medios fallaron: ', 'The artwork was saved, but some media failed: ') + mediaErrors[0])
    }

    // Recargar imágenes actualizadas desde la base de datos
    const { data: refreshedImages } = await supabase
      .from('artwork_images')
      .select('*')
      .eq('artwork_id', id)
      .order('display_order', { ascending: true })

    if (refreshedImages) {
      setAdditionalImages(refreshedImages)
    }

    if (!mediaErrors.length) setSuccessMsg(t('Obra e imágenes actualizadas correctamente.', 'Artwork and images updated successfully.'))
    window.scrollTo({ top: 0, behavior: 'smooth' })
    setSaving(false)
  }

  const savedVideos = additionalImages.filter(img => !img.isDeleted && img.id && img.media_type === 'video' && img.image_url)

  if (loading) {
    return (
      <div className={styles.loading}>
        <InlineLoading description={t('Cargando datos de la obra…', 'Loading artwork data…')} />
      </div>
    )
  }

  return (
    <main className={styles.shell}>
      <div className={styles.inner}>
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>{t('Panel administrativo — Estudio JBU', 'Admin Panel — Estudio JBU')}</p>
            <h1 className={styles.title}>
              {t('Editar obra', 'Edit artwork')}
              {formData.sku && <span className={styles.sku}>{formData.sku.toUpperCase()}</span>}
            </h1>
          </div>
          <Button as={Link} href={returnPath} kind="ghost" size="md" renderIcon={ArrowLeft}>
            {t('Volver al inventario', 'Back to inventory')}
          </Button>
        </header>

        <div className={styles.stack}>
          {errorMsg && (
            <InlineNotification kind="error" title={t('No se pudieron guardar los cambios', 'Changes could not be saved')} subtitle={errorMsg} lowContrast />
          )}
          {(() => {
            const sr = seriesList.find((x) => x.id === formData.series_id)
            const soon = sr?.editorial_status === 'coming_soon' && !(sr.auto_launch && sr.launch_date && new Date(sr.launch_date) <= new Date())
            return soon ? (
              <InlineNotification kind="info" lowContrast hideCloseButton title={t('Oculta del descubrimiento público', 'Hidden from public discovery')} subtitle={t('Oculta de la portada y el catálogo porque su Serie está en "Próximamente". Se mostrará sola al lanzar la Serie.', 'Hidden from public discovery because its Series is UPCOMING. It will appear automatically when the Series launches.')} />
            ) : null
          })()}
          {successMsg && (
            <InlineNotification kind="success" title={t('Cambios guardados', 'Changes saved')} subtitle={successMsg} lowContrast />
          )}

          <section id="artwork-versions" className={styles.section}>
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>{t('Versiones de la obra', 'Artwork versions')}</h2>
            </div>
            <ArtworkVersionManager key={id} artworkId={id}
              onDetached={() => setVersionFlags({ historical: false, draft: false })} />
          </section>

          <form onSubmit={handleSubmit} className={styles.form}>
            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <div>
                  <h2 className={styles.sectionTitle}>{t('Identificación de la obra', 'Artwork identification')}</h2>
                  <p className={styles.sectionHelp}>{t('Información principal que aparecerá en inventario, catálogo y certificado.', 'Main information shown in inventory, catalog and certificate.')}</p>
                </div>
              </div>
              <div className={styles.grid2}>
                <ArtworkIdentityFields kind={formData.artwork_kind} artistId={formData.artist_profile_id}
                  onKindChange={(value: string) => setFormData(prev => ({ ...prev, artwork_kind: value }))}
                  onArtistChange={(value: string) => setFormData(prev => ({ ...prev, artist_profile_id: value }))} />
                <TextInput id="title" name="title" labelText={t('Título', 'Title')} value={formData.title} onChange={handleChange} required />
                <TextInput id="sku" name="sku" labelText={t('SKU', 'SKU')} value={formData.sku} onChange={handleChange} required />
                <div>
                  <div className={styles.sectionHead}>
                    <span className={styles.sectionTitle}>{t('Serie', 'Series')}</span>
                    <Button type="button" kind="ghost" size="sm" renderIcon={Add} onClick={() => setIsSeriesModalOpen(true)}>{t('Crear serie', 'Create series')}</Button>
                  </div>
                  <Select id="series" name="series" value={formData.series} onChange={handleChange} labelText="" hideLabel>
                    {seriesList.map((s) => <SelectItem key={s.id} value={s.title.toUpperCase()} text={s.title.toUpperCase()} />)}
                  </Select>
                </div>
                <EnumSelect enumName="artwork_status" label={t('Estatus del catálogo', 'Catalog status')} name="status" disabled={versionFlags.draft} value={formData.status} onChange={handleChange} />
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <div><h2 className={styles.sectionTitle}>{t('Publicación', 'Publishing')}</h2><p className={styles.sectionHelp}>{t('Controla si la pieza aparece en los espacios destacados.', 'Controls whether the piece appears in featured spaces.')}</p></div>
              </div>
              <div className={styles.toggleRow}>
                <div><p className={styles.sectionTitle}>{t('Destacada dentro de su serie', 'Featured within series')}</p><p className={styles.sectionHelp}>{t('Puede aparecer junto a la obra principal en la sección de su serie en la portada. La obra principal se elige en Admin → Series.', 'It can appear next to the main artwork in its series section on the home page. The main artwork is chosen in Admin → Series.')}</p></div>
                <Toggle id="featured" labelText={t('Destacada dentro de su serie', 'Featured within series')} labelA={t('No', 'No')} labelB={t('Sí', 'Yes')} hideLabel toggled={formData.featured} onToggle={(checked) => setFormData(prev => ({ ...prev, featured: checked }))} />
              </div>
            </section>

            <PhysicalEditionManager artworkId={id} catalogSaveRevision={catalogSaveRevision} />

            <section className={styles.section}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Precio y ficha técnica', 'Pricing and technical sheet')}</h2></div></div>
              <Select id="delivery_category" name="delivery_category" labelText={t('Categoría de entrega local','Local delivery category')} disabled={!deliveryColumn} value={formData.delivery_category} onChange={handleChange}><SelectItem value="" text={t('Sin clasificar','Unclassified')} /><SelectItem value="standard" text={t('Estándar','Standard')} /><SelectItem value="large" text={t('Grande / entrega especial','Large / special delivery')} /></Select>
              <div className={styles.grid4}>
                <ShippingPolicyField id="artwork-shipping-policy" productId={id}/><ShippingCountriesField id="artwork-shipping-countries" value={formData.allowed_shipping_countries} onChange={(value: string[]) => setFormData(prev => ({ ...prev, allowed_shipping_countries: value }))} />
                <TextInput id="base_price_mxn" name="base_price_mxn" type="number" labelText={t('Precio base (MXN)', 'Base price (MXN)')} value={formData.base_price_mxn} onChange={handleChange} />
                <TextInput id="calculated_price_mxn" name="calculated_price_mxn" type="number" labelText={t('Precio calculado (MXN)', 'Calculated price (MXN)')} value={formData.calculated_price_mxn} onChange={handleChange} />
                <TextInput id="current_tier" name="current_tier" type="number" labelText={t('Nivel actual', 'Current tier')} value={formData.current_tier} onChange={handleChange} />
                <TextInput id="tier_multiplier" name="tier_multiplier" type="number" step="0.01" labelText={t('Multiplicador', 'Multiplier')} value={formData.tier_multiplier} onChange={handleChange} />
              </div>
              <div style={{ marginTop: '1rem' }}>
                <RadioButtonGroup
                  legendText={t('Presentación del precio', 'Price display')}
                  name="price_display_mode"
                  valueSelected={formData.price_display_mode}
                  disabled={!priceModeColumn}
                  onChange={(value: string | number | undefined) => setFormData(prev => ({ ...prev, price_display_mode: String(value || 'SHOW_PRICE') }))}
                >
                  <RadioButton id="price-mode-show" value="SHOW_PRICE" labelText={t('Mostrar precio y permitir compra', 'Show price and allow purchase')} />
                  <RadioButton id="price-mode-contact" value="CONTACT_FOR_PRICE" labelText={t('Ocultar precio · Consultar precio', 'Hide price · Ask for price')} />
                </RadioButtonGroup>
                {!priceModeColumn && (
                  <p className={styles.sectionHelp}>{t('Aplica la migración 20261103 para cambiar esta opción.', 'Apply migration 20261103 to change this option.')}</p>
                )}
              </div>
              <div className={styles.grid3} style={{ marginTop: '1rem' }}>
                <TextInput id="year" name="year" type="number" labelText={t('Año', 'Year')} value={formData.year} onChange={handleChange} />
                <TextInput id="medium" name="medium" labelText={t('Técnica / medio', 'Medium / technique')} value={formData.medium} onChange={handleChange} />
                <TextInput id="dimensions" name="dimensions" labelText={t('Dimensiones', 'Dimensions')} placeholder={t('Ej. 50 x 70 cm', 'E.g. 50 x 70 cm')} value={formData.dimensions} onChange={handleChange} />
              </div>
              <div style={{ marginTop: '1rem' }}>
                <TextArea id="description" name="description" labelText={t('Descripción', 'Description')} rows={4} value={formData.description} onChange={handleChange} />
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <div>
                  <h2 className={styles.sectionTitle}>{t('Versión en inglés', 'English version')}</h2>
                  <p className={styles.sectionHelp}>{t('Opcional. Si se deja vacío, se mostrará el texto en español.', 'Optional. If left empty, the Spanish text is shown.')}</p>
                </div>
              </div>
              <div className={styles.grid3}>
                <TextInput id="title_en" name="title_en" labelText={t('Título (inglés)', 'Title (English)')} value={formData.title_en} onChange={handleChange} />
                <TextInput id="medium_en" name="medium_en" labelText={t('Técnica / medio (inglés)', 'Medium / technique (English)')} value={formData.medium_en} onChange={handleChange} />
                <TextInput id="technique_en" name="technique_en" labelText={t('Técnica (inglés)', 'Technique (English)')} value={formData.technique_en} onChange={handleChange} />
              </div>
              <div style={{ marginTop: '1rem' }}>
                <TextArea id="description_en" name="description_en" labelText={t('Descripción (inglés)', 'Description (English)')} rows={4} value={formData.description_en} onChange={handleChange} />
              </div>
            </section>

            <section id="artwork-primary-photo" className={styles.section}>
              <div className={styles.sectionHead}>
                <div><h2 className={styles.sectionTitle}>{t('Fotografía principal', 'Primary photography')}</h2><p className={styles.sectionHelp}>{t('Arrastra una imagen o selecciónala. La vista previa conserva la obra completa sin recortarla.', 'Drag an image or select it. The preview keeps the full artwork uncropped.')}</p></div>
              </div>
              <div className={styles.uploaderPanel}>
                <ImageUploader key={formData.primary_image_url || 'primary-empty'} currentUrl={getFormattedImageUrl(formData.primary_image_url)} onUploadComplete={(url: string) => setFormData(prev => ({ ...prev, primary_image_url: url }))} />
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <div><h2 className={styles.sectionTitle}>{t('Galería: fotos y video', 'Gallery: photos and video')}</h2><p className={styles.sectionHelp}>{t('Arrastra o usa las flechas para ordenar. El orden se respeta en la ficha pública. La principal siempre es una imagen.', 'Drag or use the arrows to reorder. The public page follows this order. The primary is always an image.')}</p></div>
                <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                  <Button type="button" size="sm" kind="secondary" renderIcon={Add} onClick={() => handleAddAdditionalImage('image')}>{t('Agregar imagen', 'Add image')}</Button>
                  <Button type="button" size="sm" kind="tertiary" renderIcon={Video} onClick={() => handleAddAdditionalImage('video')}>{t('Agregar video', 'Add video')}</Button>
                </div>
              </div>
              <div style={{ marginBottom: '1.5rem', maxWidth: '28rem' }}>
                <Select
                  id="intro_video_id"
                  labelText={t('Video de introducción cinemática', 'Cinematic intro video')}
                  helperText={savedVideos.length === 0
                    ? t('Agrega y guarda un video en la galería para poder elegirlo.', 'Add and save a gallery video to select it.')
                    : t('Se reproduce al entrar a la obra. Usa un video que ya está en la galería.', 'Plays when entering the artwork. Uses a video already in the gallery.')}
                  value={introVideoId}
                  disabled={savedVideos.length === 0}
                  onChange={(e) => setIntroVideoId(e.target.value)}
                >
                  <SelectItem value="" text={t('Ninguno', 'None')} />
                  {savedVideos.map((v, i) => (
                    <SelectItem key={String(v.id)} value={String(v.id)} text={v.caption || `${t('Video', 'Video')} ${i + 1}`} />
                  ))}
                </Select>
              </div>
              <div className={styles.gallery}>
                {additionalImages.filter(img => !img.isDeleted).length === 0 && <p className={styles.empty}>{t('No hay medios adicionales. Agrega detalles, textura, vista lateral, enmarcado o un video corto.', 'No additional media. Add details, texture, side view, framing or a short video.')}</p>}
                {additionalImages.map((img, index) => {
                  if (img.isDeleted) return null
                  const isVideo = img.media_type === 'video'
                  const position = additionalImages.slice(0, index).filter(i => !i.isDeleted).length + 2
                  return (
                    <article
                      key={img.id || `new-${index}`}
                      className={styles.galleryItem}
                      draggable
                      onDragStart={() => setDragIndex(index)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => { if (dragIndex !== null) moveMedia(dragIndex, index); setDragIndex(null) }}
                      onDragEnd={() => setDragIndex(null)}
                      style={dragIndex === index ? { opacity: .5 } : undefined}
                    >
                      <div className={styles.galleryItemHead}>
                        <span className={styles.galleryIndex} style={{ display: 'inline-flex', alignItems: 'center', gap: '.5rem', cursor: 'grab' }}>
                          <Draggable size={16} aria-hidden="true" />
                          {String(position).padStart(2, '0')} · {isVideo ? <><Video size={14} /> {t('Video', 'Video')}</> : <><ImageIcon size={14} /> {t('Imagen', 'Image')}</>}
                          {isVideo && img.id && String(img.id) === introVideoId && (
                            <span style={{ color: 'var(--jbu-purple)', fontWeight: 600 }}>★ {t('Intro cinemática', 'Cinematic intro')}</span>
                          )}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '.25rem' }}>
                          {!isVideo && img.image_url && (
                            <Button type="button" size="sm" kind="ghost" renderIcon={StarFilled} onClick={() => makePrimary(index)}>{t('Hacer principal', 'Make primary')}</Button>
                          )}
                          <Button type="button" size="sm" kind="ghost" renderIcon={ArrowUp} hasIconOnly iconDescription={t('Subir', 'Move up')} disabled={visibleNeighbor(index, -1) < 0} onClick={() => moveMedia(index, visibleNeighbor(index, -1))} />
                          <Button type="button" size="sm" kind="ghost" renderIcon={ArrowDown} hasIconOnly iconDescription={t('Bajar', 'Move down')} disabled={visibleNeighbor(index, 1) >= additionalImages.length} onClick={() => moveMedia(index, visibleNeighbor(index, 1))} />
                          <Button type="button" size="sm" kind="danger--ghost" renderIcon={TrashCan} hasIconOnly iconDescription={isVideo ? t('Eliminar video', 'Delete video') : t('Eliminar imagen', 'Delete image')} onClick={() => handleRemoveAdditionalImage(index)} />
                        </div>
                      </div>
                      <div className={styles.galleryFields}>
                        {isVideo ? (
                          <VideoUploader id={`video-${index}`} currentUrl={img.image_url} onChange={(url: string) => handleUpdateAdditionalImage(index, 'image_url', url)} />
                        ) : (
                          <ImageUploader key={img.image_url || `empty-${index}`} currentUrl={getFormattedImageUrl(img.image_url)} onUploadComplete={(url: string) => handleUpdateAdditionalImage(index, 'image_url', url)} />
                        )}
                        <div className={styles.sideFields}>
                          <TextInput id={`caption-${index}`} labelText={t('Descripción / leyenda', 'Description / caption')} placeholder={isVideo ? t('Ej. Recorrido de la superficie', 'E.g. Surface walkthrough') : t('Ej. Detalle de textura', 'E.g. Texture detail')} value={img.caption || ''} onChange={(e) => handleUpdateAdditionalImage(index, 'caption', e.target.value)} />
                          <TextInput id={`alt-${index}`} labelText={t('Texto alternativo (accesibilidad)', 'Alt text (accessibility)')} placeholder={t('Ej. vista lateral', 'E.g. side view')} value={img.alt_text || ''} onChange={(e) => handleUpdateAdditionalImage(index, 'alt_text', e.target.value)} />
                          {!isVideo && <label style={{display:'flex',alignItems:'center',gap:'.6rem',cursor:'pointer'}}><input type="checkbox" checked={img.is_print_image === true} onChange={(e) => handleUpdateAdditionalImage(index, 'is_print_image', e.target.checked)} />{t('Usar para prints', 'Use for prints')}</label>}
                          {isVideo && (
                            <div>
                              <p className={styles.galleryIndex} style={{ marginBottom: '.5rem' }}>{t('Póster del video (opcional)', 'Video poster (optional)')}</p>
                              <ImageUploader key={img.poster_url || `poster-${index}`} currentUrl={getFormattedImageUrl(img.poster_url || '')} onUploadComplete={(url: string) => handleUpdateAdditionalImage(index, 'poster_url', url)} />
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Propiedad y certificado', 'Ownership and certificate')}</h2></div></div>
              <div className={styles.grid2}>
                <Select
                  id="availability_status"
                  disabled={versionFlags.historical || versionFlags.draft}
                  name="availability_status"
                  labelText={t('Disponibilidad de venta', 'Sale availability')}
                  value={formData.availability_status}
                  onChange={handleChange}
                >
                  <SelectItem value="" text={t('Derivada del estatus de propiedad', 'Derived from ownership status')} />
                  <SelectItem value="AVAILABLE" text={t('Disponible', 'Available')} />
                  <SelectItem value="RESERVED" text={t('Reservada', 'Reserved')} />
                  <SelectItem value="SOLD" text={t('Vendida', 'Sold')} />
                  <SelectItem value="NOT_FOR_SALE" text={t('No a la venta', 'Not for Sale')} />
                </Select>
                <p className={styles.sectionHelp} style={{ gridColumn: '1 / -1' }}>
                  {t(
                    'Controla si la obra puede comprarse o recibir pujas. Nunca cambia la visibilidad del catálogo.',
                    'Controls whether the artwork may be purchased or bid on. It never changes catalog visibility.'
                  )}
                </p>
                <EnumSelect enumName="ownership_status" label={t('Estatus de propiedad y certificado', 'Ownership and certificate status')} name="ownership_status" disabled={versionFlags.historical || versionFlags.draft} value={formData.ownership_status} onChange={handleOwnershipChange} />
                <p className={styles.sectionHelp} style={{ gridColumn: '1 / -1' }}>
                  {t(
                    'Ciclo de propiedad y certificado. Nunca vuelve una obra comprable; para venderla de nuevo usa Disponibilidad de venta.',
                    'Ownership and certificate lifecycle. It never makes an artwork purchasable again; use Sale availability to re-list.'
                  )}
                </p>
                <TextInput id="claim_token" name="claim_token" labelText={t('Código de reclamación', 'Claim code')} value={formData.claim_token} onChange={handleChange} />
                <TextInput id="current_owner_id" name="current_owner_id" labelText={t('Propietario actual (UUID)', 'Current owner (UUID)')} value={formData.current_owner_id} onChange={handleChange} />
                <TextInput id="pending_owner_id" name="pending_owner_id" labelText={t('Propietario pendiente (UUID)', 'Pending owner (UUID)')} value={formData.pending_owner_id} onChange={handleChange} />
                <TextInput id="certificate_hash" name="certificate_hash" labelText={t('Hash del certificado', 'Certificate hash')} value={formData.certificate_hash} onChange={handleChange} />
                <TextInput id="certificate_issued_at" name="certificate_issued_at" type="datetime-local" labelText={t('Fecha de emisión', 'Issue date')} value={formData.certificate_issued_at} onChange={handleChange} />
              </div>
              <div style={{ marginTop: '1rem' }}>
                <TextArea id="claim_notes" name="claim_notes" labelText={t('Notas de reclamación', 'Claim notes')} rows={3} value={formData.claim_notes} onChange={handleChange} />
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Mercado secundario', 'Secondary market')}</h2></div></div>
              <div className={styles.toggleRow}>
                <div><p className={styles.sectionTitle}>{t('Habilitar reventa', 'Enable resale')}</p><p className={styles.sectionHelp}>{t('Indica si el propietario actual ofrece la obra.', 'Indicates if the current owner is offering the artwork.')}</p></div>
                <Toggle id="is_for_resale" labelText={t('Habilitar reventa', 'Enable resale')} labelA={t('No', 'No')} labelB={t('Sí', 'Yes')} hideLabel toggled={formData.is_for_resale} onToggle={(checked) => setFormData(prev => ({ ...prev, is_for_resale: checked }))} />
              </div>
              {formData.is_for_resale && (
                <div className={styles.grid2} style={{ marginTop: '1rem' }}>
                  <TextInput id="resale_price_mxn" name="resale_price_mxn" type="number" labelText={t('Precio de reventa (MXN)', 'Resale price (MXN)')} value={formData.resale_price_mxn} onChange={handleChange} />
                  <TextInput id="resale_checkout_url" name="resale_checkout_url" type="url" labelText={t('Enlace de pago', 'Checkout link')} value={formData.resale_checkout_url} onChange={handleChange} />
                </div>
              )}
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Ofertas', 'Offers')}</h2></div></div>
              <div className={styles.toggleRow}>
                <div><p className={styles.sectionTitle}>{t('Permitir ofertas', 'Allow offers')}</p><p className={styles.sectionHelp}>{offersColumn ? t('Cuando está activado, los coleccionistas pueden enviar una oferta privada por esta obra. Esto es independiente de las pujas en subasta.', 'When enabled, collectors may submit a private offer for this artwork. This is independent from auction bidding.') : t('Aplica la migración 20261019 para poder cambiar esta opción.', 'Apply migration 20261019 to change this option.')}</p></div>
                <Toggle id="accepts_offers" labelText={t('Permitir ofertas', 'Allow offers')} labelA={t('No', 'No')} labelB={t('Sí', 'Yes')} hideLabel disabled={!offersColumn || versionFlags.historical || versionFlags.draft} toggled={formData.accepts_offers} onToggle={(checked) => setFormData(prev => ({ ...prev, accepts_offers: checked }))} />
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Impresiones', 'Prints')}</h2></div></div>
              <div className={styles.toggleRow}>
                <div><p className={styles.sectionTitle}>{t('Disponible para impresiones', 'Available for prints')}</p><p className={styles.sectionHelp}>{versionFlags.historical
                  ? t('Permite publicar impresiones de esta versión. El original seguirá fuera de venta.', 'Allows prints from this version to be published. The original remains off sale.')
                  : t('Permite ofrecer reproducciones aunque la obra original esté vendida.', 'Allows offering reproductions even if the original artwork is sold.')}</p></div>
                <Toggle id="allows_prints" labelText={t('Disponible para impresiones', 'Available for prints')} labelA={t('No', 'No')} labelB={t('Sí', 'Yes')} hideLabel toggled={formData.allows_prints} onToggle={(checked) => setFormData(prev => ({ ...prev, allows_prints: checked }))} />
              </div>
              {formData.allows_prints && (
                <div className={styles.grid4} style={{ marginTop: '1rem' }}>
                  <Select id="print_type" name="print_type" labelText={t('Tipo de edición', 'Edition type')} value={formData.print_type} onChange={handleChange}><SelectItem value="OPEN" text={t('Abierta', 'Open')} /><SelectItem value="LIMITED" text={t('Limitada', 'Limited')} /></Select>
                  <TextInput id="print_edition_size" name="print_edition_size" type="number" labelText={t('Tamaño de edición', 'Edition size')} value={formData.print_edition_size} onChange={handleChange} />
                  <TextInput id="prints_sold" name="prints_sold" type="number" labelText={t('Impresiones vendidas', 'Prints sold')} value={formData.prints_sold} onChange={handleChange} />
                  <TextInput id="print_price_mxn" name="print_price_mxn" type="number" labelText={t('Precio (MXN)', 'Price (MXN)')} value={formData.print_price_mxn} onChange={handleChange} />
                </div>
              )}
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <div>
                  <h2 className={styles.sectionTitle}>{t('Distribución', 'Distribution')}</h2>
                  <p className={styles.sectionHelp}>
                    {t(
                      'Canales donde esta obra puede compartirse hoy desde su ficha pública. Las integraciones con marketplaces llegarán después; ninguna está conectada todavía.',
                      'Channels where this artwork can be shared today from its public page. Marketplace integrations are coming later; none are connected yet.'
                    )}
                  </p>
                </div>
              </div>
              <div className={styles.toggleRow}>
                <div><p className={styles.sectionTitle}>{t('Sitio JBU', 'JBU Website')}</p></div>
                <Tag type="green" size="sm">{t('Activo', 'Live')}</Tag>
              </div>
              <div className={styles.toggleRow} style={{ marginTop: '0.5rem' }}>
                <div><p className={styles.sectionTitle}>Pinterest</p></div>
                <Tag type="blue" size="sm">{t('Compartir disponible', 'Share available')}</Tag>
              </div>
              <div className={styles.toggleRow} style={{ marginTop: '0.5rem' }}>
                <div><p className={styles.sectionTitle}>WhatsApp</p></div>
                <Tag type="blue" size="sm">{t('Compartir disponible', 'Share available')}</Tag>
              </div>
              <div className={styles.toggleRow} style={{ marginTop: '0.5rem' }}>
                <div><p className={styles.sectionTitle}>Facebook</p></div>
                <Tag type="blue" size="sm">{t('Compartir disponible', 'Share available')}</Tag>
              </div>
              <div className={styles.toggleRow} style={{ marginTop: '0.5rem' }}>
                <div><p className={styles.sectionTitle}>{t('Integraciones con marketplaces', 'Marketplace integrations')}</p></div>
                <Tag type="gray" size="sm">{t('Próximamente', 'Coming next')}</Tag>
              </div>
            </section>

            <div className={styles.submit}>
              <Button type="submit" disabled={saving} renderIcon={Save} className={styles.submitButton}>
                {saving ? t('Guardando cambios…', 'Saving changes…') : t('Guardar cambios', 'Save changes')}
              </Button>
            </div>
          </form>

          {id && (
            <section className={styles.variants}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Opciones y precios de impresiones', 'Print options and pricing')}</h2><p className={styles.sectionHelp}>{t('Gestiona tamaños, materiales y precios disponibles.', 'Manage available sizes, materials and prices.')}</p></div></div>
              <Button as={Link} href={`/admin/prints?artwork=${encodeURIComponent(id)}`} kind="secondary">
                {t('Administrar prints de esta obra', 'Manage prints for this artwork')}
              </Button>
              <PrintAssetGenerator key={id} artworkId={id} />
            </section>
          )}
          {id && (
            <section className={styles.variants}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Certificado y propiedad', 'Certificate & Ownership')}</h2><p className={styles.sectionHelp}>{t('Certificado vigente, origen y emisión manual. Independiente del precio y la disponibilidad de venta.', 'Current certificate, source and manual issuance. Independent of pricing and sale availability.')}</p></div></div>
              <CertificateOwnershipPanel artworkId={id} />
            </section>
          )}
          {id && (
            <section className={styles.variants}>
              <div className={styles.sectionHead}><div><h2 className={styles.sectionTitle}>{t('Procedencia / Historial', 'Provenance / History')}</h2><p className={styles.sectionHelp}>{t('Los registros SISTEMA se generan solos; agrega aquí cambios físicos, exposiciones o publicaciones.', 'SYSTEM records are generated automatically; add physical changes, exhibitions or publications here.')}</p></div></div>
              <ProvenanceManager artworkId={id} />
            </section>
          )}
        </div>
      </div>

      <CreateSeriesModal isOpen={isSeriesModalOpen} onClose={() => setIsSeriesModalOpen(false)} onSeriesCreated={handleSeriesCreated} />
    </main>
  )
}
