import { enableCoveragePrints } from '@/lib/printCoverageWorkflow.server'
import { invalidatePrintDetail } from '@/lib/printDetailCache.server'
import { requireCertificateAdmin, serviceClient, HttpError } from '@/lib/certificates/adminAuth.server'
import { isPrintId } from '@/lib/printManager'
import { printLayoutPolicy, PrintAssetError } from '@/lib/printAssetLayout'
import { prepareMissingPreview, generateArtworkPrintAssets, listPrintAssetVariants, previewArtworkPrintAssets, prepareDiscoveryPreviews, printAssetOptions, printAssetRequestLayout, printStagingPath } from '@/lib/printAssetGeneration.server'
import { PRINT_MASTER_BUCKET } from '@/lib/printAssetPresets'
import { printUploadPolicy, validatePrintUpload, verifyPrintUpload } from '@/lib/printUploadPolicy.server'

export const runtime = 'nodejs'
export const maxDuration = 120

const noStore = { 'Cache-Control': 'no-store' }

async function withAdmin(request, context, action) {
  try {
    const { user } = await requireCertificateAdmin(request)
    const { id } = await context.params
    if (!isPrintId(id)) throw new HttpError(400, 'invalid_artwork')
    const db = serviceClient()
    const { data: artwork, error } = await db.from('artworks').select('id,primary_image_url,is_historical_version,allows_prints,status').eq('id', id).maybeSingle()
    if (error) throw error
    if (!artwork) throw new HttpError(404, 'artwork_not_found')
    return Response.json(await action(db, artwork, user.id), { headers: noStore })
  } catch (error) {
    if (error instanceof PrintAssetError || error instanceof HttpError)
      return Response.json({ error: error.code, details: error.details }, { status: error.status, headers: noStore })
    console.error('[print assets]', error?.code || error?.name)
    return Response.json({ error: 'generation_unavailable' }, { status: 503, headers: noStore })
  }
}

export function GET(request, context) {
  return withAdmin(request, context, async (db, artwork) => {
    const master = new URL(request.url).searchParams.get('master')
    if (master !== null) {
      if (!isPrintId(master)) throw new HttpError(400, 'invalid_options')
      const { data, error } = await db.from('print_asset_generations').select('production_file_path,size,layout')
        .eq('artwork_id', artwork.id).eq('print_id', master).eq('is_current', true).maybeSingle()
      if (error) throw error
      if (!data?.production_file_path) throw new HttpError(404, 'master_not_found')
      const { data: signed, error: signError } = await db.storage.from(PRINT_MASTER_BUCKET)
        .createSignedUrl(data.production_file_path, 300, { download: 'JBU-' + data.size + '-' + (data.layout?.outputDpi ?? 300) + 'dpi.jpg' })
      if (signError || !signed?.signedUrl) throw new HttpError(503, 'storage_failed')
      return { url: signed.signedUrl }
    }

    const [gallery, provenance, variants, prepared] = await Promise.all([
      db.from('artwork_images').select('id,image_url,media_type').eq('artwork_id', artwork.id).order('display_order'),
      db.from('provenance_event_images_public').select('id,image_url').eq('artwork_id', artwork.id).order('display_order'),
      listPrintAssetVariants(db, artwork.id),
      db.from('artwork_prints').select('id,title,size,size_code,orientation,border_unit,border_value').eq('artwork_id',artwork.id).order('id'),
    ])
    if (gallery.error || provenance.error || prepared.error) throw gallery.error || provenance.error || prepared.error
    return {
      primary: artwork.primary_image_url,
      preparedVariants:prepared.data || [],
      policy: printLayoutPolicy(),
      uploadPolicy: await printUploadPolicy(db),
      gallery: (gallery.data || []).filter(row => row.image_url && row.media_type !== 'video'),
      provenance: (provenance.data || []).filter(row => row.image_url),
      variants: variants.map(({ generated, ...row }) => ({
        ...row,
        generated: generated && { revisionId: generated.revision_id, preview: generated.preview_image_url, effectiveDpi: generated.layout?.effectiveDpi ?? generated.effective_dpi,
          status: generated.production_status, layout: generated.layout },
      })),
    }
  })
}

export function POST(request, context) {
  return withAdmin(request, context, async (db, artwork, adminId) => {
    const input = await request.json().catch(() => null)
    if (['upload', 'upload_complete'].includes(input?.action)) {
      if (!isPrintId(input.requestId)) throw new HttpError(400, 'invalid_upload')
      const uploadPolicy = await printUploadPolicy(db)
      validatePrintUpload(input, uploadPolicy)
      const path = printStagingPath(artwork.id, adminId, input.requestId)
      if (input.action === 'upload_complete') {
        await verifyPrintUpload(db, path, input, uploadPolicy)
        return { complete: true }
      }
      const { data, error } = await db.storage.from(PRINT_MASTER_BUCKET).createSignedUploadUrl(path)
      if (error || !data?.token) throw new HttpError(503, 'storage_failed')
      return { path, token: data.token, uploadPolicy }
    }
    if (input?.action === 'enable_prints') {
      const result = await enableCoveragePrints(db, artwork)
      invalidatePrintDetail()
      return result
    }
    if (['coverage_save', 'coverage_preview'].includes(input?.action) && artwork.status === 'ARCHIVED')
      throw new HttpError(409, 'artwork_archived')
    const policy = printLayoutPolicy()
    const config = { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, siteUrl: process.env.NEXT_PUBLIC_SITE_URL }
    if (['review_missing_preview','save_missing_preview'].includes(input?.action)) {
      const result=await prepareMissingPreview(db,artwork,input,config,policy,{actor:adminId})
      if(input.action==='save_missing_preview')invalidatePrintDetail()
      return result
    }
    if (input?.action === 'coverage_preview' || input?.action === 'coverage_save') {
      try {
        return await prepareDiscoveryPreviews(db, artwork, adminId, input, config, policy)
      } finally {
        if (input.action === 'coverage_save') invalidatePrintDetail()
      }
    }
    if (input?.action === 'preview') {
      return previewArtworkPrintAssets(db, artwork, adminId, printAssetRequestLayout(input, policy), config, policy)
    }
    const results = await generateArtworkPrintAssets(db, artwork, adminId, printAssetOptions(input, policy), config, { policy })
    if(results.some(row=>row.ok))invalidatePrintDetail()
    return { results }
  })
}
