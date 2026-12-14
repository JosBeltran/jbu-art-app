import {verifyReview} from './masterApproval.server.js'
import { createHash, randomUUID } from 'node:crypto'
import { PRINT_SIZE_CATALOG } from './artworkPrintSizes.js'
import { deferredPrintMaster } from './deferredPrintMaster.server.js'
import { printAssetGeometry, printLayoutPolicy, PrintAssetError } from './printAssetLayout.js'
import { readPublicSource, readSource, removeFiles } from './printAssetGeneration.server.js'
import { PRINT_MASTER_BUCKET } from './printAssetPresets.js'
import { inspectPrintSource, renderPrintMaster, renderPrintPaperPreview } from './printAssetRender.server.js'
import { assessPreparedFiles, preparedPaperPreview } from './preparedPrintFiles.server.js'
import { printBorder, printBorderMm, printOrientation } from './printPresentation.js'
import { printUploadPolicy } from './printUploadPolicy.server.js'

export function artworkPrintMasterGeometry(print, dimensions) {
  const preset = Object.hasOwn(PRINT_SIZE_CATALOG, print.size_code) ? PRINT_SIZE_CATALOG[print.size_code] : null
  if (!preset) throw new PrintAssetError('invalid_print_size')
  let borderSpec
  try {
    borderSpec = printBorder(print)
    printBorderMm(print, print.size_code)
  } catch {
    throw new PrintAssetError('invalid_print_border')
  }
  const policy = printLayoutPolicy()
  const geometry = printAssetGeometry(print.size_code, {
    mode: 'preset',
    orientation: print.orientation || 'auto',
    outputDpi: policy.outputDpi,
    borderMm: 0,
    borderSpec,
  }, dimensions, policy, { ...preset, orientations: ['portrait', 'landscape'] })
  const orientation = printOrientation(geometry.width, geometry.height)
  if (print.orientation && print.orientation !== orientation) throw new PrintAssetError('aspect_mismatch', 422)
  return geometry
}

// Reuse only the paper preview associated with this immutable preset revision.
// Generation still downloads and verifies the actual source against this key.
function presetInspection(print, current, artwork, config) {
  const layout = current?.layout
  const ref = current?.source_image_ref
  if (layout?.algorithmVersion !== 1 || layout.mode !== 'preset' || !layout.interpolationApproved ||
      layout.crop != null || layout.fitStrategy !== 'contain' || !current.revision_id ||
      current.production_file_path || current.production_status === 'MASTER_READY' ||
      current.print_id !== print.id || current.artwork_id !== artwork.id || current.size !== print.size_code ||
      ref?.kind !== 'primary' || !ref.url || ref.url !== artwork.primary_image_url ||
      !/^[a-f0-9]{64}$/.test(ref.sha256) || !print.image_url || print.image_url !== current.preview_image_url ||
      ![layout.width,layout.height,layout.effectiveDpi].every(value=>Number.isFinite(value) && value>0) ||
      layout.effectiveDpi < layout.minimumEffectiveDpi) return null
  const prefix = config.supabaseUrl?.replace(/\/$/,'') + '/storage/v1/object/public/artworks/print-previews/' +
    artwork.id + '/' + current.size.toLowerCase() + '/'
  if (!print.image_url.startsWith(prefix) || !/^[a-z0-9-]+\/[a-z0-9-]+\/preview\.webp$/i.test(print.image_url.slice(prefix.length))) return null
  return {
    key:createHash('sha256').update(current.revision_id).update(ref.sha256).digest('hex'),
    savedPreview:true, image:print.image_url, width:layout.width, height:layout.height,
    effectiveDpi:layout.effectiveDpi, marginsMm:layout.marginsMm, errors:layout.effectiveDpi<150?['insufficient_resolution']:[],
  }
}

export async function artworkPrintPrimaryMaster(db, print, current, admin, options, config, { fetchSource = fetch } = {}) {
  const generate = options.action === 'generate'
  const { data: artwork, error } = await db.from('artworks').select('id,primary_image_url').eq('id', print.artwork_id).single()
  if (error) throw error
  if (options.action === 'inspect_primary' && !options.forceInspection) {
    const saved = presetInspection(print, current, artwork, config)
    if (saved) return saved
  }
  if (current?.layout?.algorithmVersion === 1) {
    const result = await deferredPrintMaster(db, artwork, current, admin, { ...options, source: 'primary', generate }, config, { fetchSource, primaryReview:true })
    return generate || result.production ? result : { ...result,
      width: current.layout.width, height: current.layout.height, marginsMm: current.layout.marginsMm }

  }

  const source = await readSource(db, artwork, { source: 'primary' }, null, config, fetchSource)
  const geometry = artworkPrintMasterGeometry(print, await inspectPrintSource(source.input))
  const sourceSha = createHash('sha256').update(source.input).digest('hex')
  const key = createHash('sha256').update(JSON.stringify([
    print.id, current?.revision_id, print.paper_type, print.image_url, sourceSha, geometry,
  ])).digest('hex')
  const errors = geometry.effectiveDpi < 150 ? ['insufficient_resolution'] : []
  if (!generate) {
    const thumbnail = await renderPrintPaperPreview(source.input, geometry)
    return { key, errors, image: 'data:image/webp;base64,' + thumbnail.toString('base64'),
      width: geometry.width, height: geometry.height, effectiveDpi: geometry.effectiveDpi, marginsMm: geometry.marginsMm }
  }
  const approval=verifyReview(options,key,admin,geometry.effectiveDpi,errors)

  const master = await renderPrintMaster(source.input, geometry)
  const uploadPolicy = await printUploadPolicy(db)
  if (master.length > uploadPolicy.maxBytes) throw new PrintAssetError('source_too_large', 413)
  if (!uploadPolicy.types.includes('image/jpeg')) throw new PrintAssetError('invalid_upload')

  const existingUrl = current?.preview_image_url || (print.preview_is_prepared ? print.image_url : null)
  const existingPreview = existingUrl
    ? await preparedPaperPreview(await readPublicSource(existingUrl, config, fetchSource), current)
    : null
  const plan = await assessPreparedFiles(print, existingPreview, master, current)
  // Keep the prepared preview whenever it matches the generated paper.
  const requestId = randomUUID()
  const masterPath = 'attached/' + print.artwork_id + '/' + print.id + '/' + requestId + '/master'
  const previewPath = 'print-previews/' + print.artwork_id + '/prepared/' + print.id + '/' + requestId + '/preview.webp'
  const masters = db.storage.from(PRINT_MASTER_BUCKET)
  const previews = db.storage.from('artworks')
  let committedOrUnknown = false
  try {
    const stored = await masters.upload(masterPath, master, { contentType: 'image/jpeg', upsert: false })
    if (stored.error) throw new PrintAssetError('storage_master_copy_failed', 503)
    if (!existingUrl) {
      const storedPreview = await previews.upload(previewPath, plan.publicPreview, {
        contentType: 'image/webp', upsert: false, cacheControl: '31536000',
      })
      if (storedPreview.error) throw new PrintAssetError('storage_preview_failed', 503)
    }
    committedOrUnknown = true
    const { data, error: saveError } = await db.rpc('commit_prepared_print_files', {
      _print: print.id, _expected: current?.revision_id || null, _request: requestId, _by: admin,
      _preview: existingUrl || previews.getPublicUrl(previewPath).data.publicUrl,
      _master: masterPath, _layout: { ...plan.layout, marginsMm: geometry.marginsMm,
        borderValidation: 'rendered-paper-geometry', outputDpi: geometry.outputDpi, effectiveDpi: geometry.outputDpi },
      _new_preview: false,
      _source: { ...source.reference, ...approval, sourceSha256: sourceSha, sha256: plan.masterSha, uploadId: requestId,
        effectiveDpi: geometry.outputDpi, sourceEffectiveDpi: geometry.effectiveDpi, interpolated: geometry.interpolates },
      _preview_width: plan.previewMeta?.width || plan.masterMeta.width,
      _preview_height: plan.previewMeta?.height || plan.masterMeta.height,
    })
    if (saveError) {
      committedOrUnknown = !/^[0-9A-Z]{5}$/.test(saveError.code || '')
      throw saveError
    }
    if (!data?.revisionId) throw new PrintAssetError('storage_failed', 503)
    return { saved: true, printId: print.id, revisionId: data.revisionId }
  } finally {
    if (!committedOrUnknown) {
      await removeFiles(masters, [masterPath])
      if (!existingUrl) await removeFiles(previews, [previewPath])
    }
  }
}
