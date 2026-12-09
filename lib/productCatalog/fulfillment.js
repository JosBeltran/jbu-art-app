import {createHash} from 'node:crypto'
import {fulfillmentStage} from '../orderPresentation.js'
import { HttpError } from '../certificates/adminAuth.server.js'
import {orderFulfillment} from './orderFulfillment.js'
import { checked } from './service.js'

export function productionEnabled(session) {
  return process.env.ENABLE_PRODUCT_PROVIDER_SUBMISSION === 'true' &&
    process.env.VERCEL_ENV === 'production' && Boolean(session?.startsWith('cs_live_'))
}

function testDraftKeyConfigured() {
  return Boolean(process.env.GELATO_TEST_DRAFT_API_KEY &&
    process.env.GELATO_TEST_DRAFT_API_KEY!==process.env.GELATO_API_KEY)
}

function gelatoOrder(remote, job) {
  if (!remote?.id || remote.orderReferenceId !== job.id ||
      (job.provider_order_id && remote.id !== job.provider_order_id)) {
    throw new HttpError(409, 'provider_order_mismatch')
  }
  if (remote.orderType !== 'draft' && (remote.orderType !== 'order' ||
      !remote.fulfillmentStatus || remote.fulfillmentStatus === 'draft')) {
    throw new HttpError(409, 'fulfillment_reconciliation_required')
  }
  return remote
}

const jobs = db => db.from('catalog_fulfillment_jobs')

async function persistGelato(db, job, remote, states) {
  const order = gelatoOrder(remote, job)
  return checked(jobs(db).update({provider_order_id:order.id,provider_status:order.fulfillmentStatus,
    ...(order.orderType === 'order' ? {state:'submitted'} : {})})
    .eq('id',job.id).in('state',states).select('id,state,provider_status,provider_order_id')
    .maybeSingle(),'fulfillment_already_claimed')
}

async function providerInput(db, jobId, claimed) {
  const {snapshot,address,shippingMethod} = claimed
  if (![claimed.name, claimed.email, address.line1, address.city, address.postal_code, address.country, shippingMethod]
    .every(value => typeof value === 'string' && value.trim())) throw new HttpError(409, 'fulfillment_destination_incomplete')
  const {signedUrl} = await checked(db.storage.from('print-masters').createSignedUrl(claimed.storagePath,86400))
  return {reference:jobId,variantId:snapshot.externalVariantId,quantity:snapshot.quantity,
    configuration:snapshot.configuration,currency:claimed.quoteCurrency,address,shippingMethod,fileUrl:signedUrl,
    recipient:{name:claimed.name,email:claimed.email,phone:claimed.phone},printArea:'default'}
}

export function fulfillmentService(db, actor, adapter) {
  return {
    async orderFulfillment({orderId}) {
      const data=await orderFulfillment(db,orderId)
      return {...data,draftsEnabled:process.env.ENABLE_GELATO_DRAFTS==='true' &&
        (data.test ? testDraftKeyConfigured() : process.env.VERCEL_ENV==='production'),
        submissionEnabled:productionEnabled('cs_live_') }
    },
    async linkPaidMaster({orderItemId,mappingId}) {
      await checked(db.rpc('link_paid_catalog_master',{_actor:actor,_item:orderItemId,_mapping:mappingId}))
      return {saved:true}
    },
    async listFulfillment({ offset = 0 }) {
      return checked(db.from('catalog_fulfillment_jobs').select('id,order_item_id,provider_code,state,provider_order_id,provider_status,country')
        .order('created_at', { ascending: false }).range(offset, offset + 24))
    },
    async prepareFulfillment({ orderItemId, mappingId }) {
      const id = await checked(db.rpc('prepare_catalog_fulfillment', { _actor: actor, _item: orderItemId, _mapping: mappingId }))
      return { id }
    },
    async quoteFulfillment({ jobId, candidateId, currency }) {
      const context = await checked(db.rpc('catalog_fulfillment_quote_context', { _job: jobId }), 'job_missing')
      if (!candidateId) {
        const candidates = await checked(db.from('product_discovery_candidates').select('id')
          .eq('provider_code',context.provider).eq('external_variant_id',context.snapshot.externalVariantId)
          .order('created_at',{ascending:false}).limit(1))
        if (!candidates.length) throw new HttpError(409,'candidate_missing')
        candidateId=candidates[0].id
      }
      const candidate = await checked(db.from('product_discovery_candidates').select('provider_code,external_variant_id')
        .eq('id', candidateId).maybeSingle(), 'candidate_missing')
      if (candidate.provider_code !== context.provider || candidate.external_variant_id !== context.snapshot.externalVariantId) {
        throw new HttpError(409, 'provider_variant_mismatch')
      }
      const { address, snapshot } = context
      const destination = { line1: address.line1, city: address.city, postalCode: address.postal_code, country: address.country,
        region: address.state }
      if (![destination.line1, destination.city, destination.postalCode, destination.country]
        .every(value => typeof value === 'string' && value.trim())) throw new HttpError(409, 'fulfillment_destination_incomplete')
      const quote = await adapter(context.provider).quote({
        currency, destination, quantity: snapshot.quantity, attributes: snapshot.configuration, variantId: snapshot.externalVariantId,
      })
      const saved = await checked(db.from('provider_quotes').insert({
        candidate_id: candidateId, country: context.country, currency: quote.currency, manufacturing_minor: quote.manufacturingMinor,
        shipping_minor: quote.shippingMinor, tax_minor: quote.taxMinor, expires_at: quote.expiresAt,
        options: { quantity: snapshot.quantity, attributes: snapshot.configuration, methods: quote.options,
          fulfillmentJobId: jobId, destinationVersion: context.destinationVersion }, created_by: actor,
      }).select('id,expires_at,currency').single())
      await checked(db.from('product_catalog_audit').insert({ actor_id: actor, operation: 'quote_fulfillment', subject_id: jobId }))
      return { ...saved, methods: quote.options, manufacturingMinor: quote.manufacturingMinor, taxMinor: quote.taxMinor }
    },
    async approveFulfillment({ jobId, quoteId, shippingMethod }) {
      await checked(db.rpc('approve_catalog_fulfillment', { _actor: actor, _job: jobId, _quote: quoteId, _method: shippingMethod }))
      return { approved: true }
    },
    async gelatoDraft({jobId, create = false, refresh = false}) {
      const job = await checked(jobs(db).select('*').eq('id',jobId).eq('provider_code','gelato').maybeSingle(),'job_missing')
      const order=await checked(db.from('orders').select('stripe_session_id').eq('id',job.order_id).single())
      const testDraft=order.stripe_session_id?.startsWith('cs_test_')
      if (testDraft ? !testDraftKeyConfigured() :
          (process.env.VERCEL_ENV!=='production' || !order.stripe_session_id?.startsWith('cs_live_'))) {
        throw new HttpError(409,'gelato_drafts_disabled')
      }
      const provider = adapter('gelato',{testDraft})
      const remote = job.provider_order_id ? await provider.getOrder(job.provider_order_id) : await provider.findOrder(jobId)
      if (remote?.orderType==='draft' && refresh && job.provider_order_id) {
        if (process.env.ENABLE_GELATO_DRAFTS!=='true') throw new HttpError(409,'gelato_drafts_disabled')
        gelatoOrder(remote,job)
        const context=await checked(db.rpc('claim_catalog_fulfillment',{_actor:actor,_job:jobId}))
        try {
          const input=await providerInput(db,jobId,context)
          const updated=gelatoOrder(await provider.saveDraft({...input,customerReference:job.order_id,
            itemReference:job.order_item_id},remote.id),job)
          if (updated.orderType==='order') return await persistGelato(db,job,updated,['submitting'])
          return await checked(jobs(db).update({state:'approved',provider_status:updated.fulfillmentStatus})
            .eq('id',jobId).eq('state','submitting').select('id,state,provider_status').maybeSingle(),'fulfillment_already_claimed')
        } catch (error) {
          // PUT always specifies draft. A failed refresh never authorizes manufacturing.
          await jobs(db).update({state:'approved'}).eq('id',jobId).eq('state','submitting')
          throw error
        }
      }
      if (remote) {
        // Reconciliation may recover a completed conversion, but a draft read
        // must never release an in-flight production claim.
        return persistGelato(db,job,remote,remote.orderType === 'draft'
          ? ['approved'] : ['approved','reconciliation_required','submitting','submitted'])
      }
      if (!create || job.gelato_create_attempted_at) throw new HttpError(409,'gelato_reference_not_found')
      if (process.env.ENABLE_GELATO_DRAFTS !== 'true') throw new HttpError(409,'gelato_drafts_disabled')
      const context = await checked(db.rpc('reserve_gelato_draft',{_actor:actor,_job:jobId}))
      const input = await providerInput(db,jobId,context).catch(async error => {
        // No POST was attempted, so a corrected local preparation can retry.
        await jobs(db).update({gelato_create_attempted_at:null}).eq('id',jobId).is('provider_order_id',null)
        throw error
      })
      const draft = await provider.saveDraft({...input,customerReference:job.order_id,itemReference:job.order_item_id})
      if (draft.orderType !== 'draft') throw new HttpError(409,'fulfillment_reconciliation_required')
      return persistGelato(db,job,draft,['approved'])
    },
    async submitFulfillment({ jobId }) {
      const job = await checked(jobs(db).select('*').eq('id',jobId).maybeSingle(),'job_missing')
      const order = await checked(db.from('orders').select('stripe_session_id').eq('id',job.order_id).single())
      if (!productionEnabled(order.stripe_session_id)) throw new HttpError(409, 'provider_submission_disabled')
      const provider = adapter(job.provider_code)
      if (job.provider_code === 'gelato' && (!job.provider_order_id || job.provider_status !== 'draft'))
        throw new HttpError(409,'gelato_draft_required')
      const claimed = await checked(db.rpc('claim_catalog_fulfillment', { _actor: actor, _job: jobId }))
      let submissionAttempted = false
      try {
        const input = await providerInput(db,jobId,claimed)
        if (job.provider_code === 'gelato') {
          const remote = gelatoOrder(await provider.getOrder(job.provider_order_id),job)
          if (remote.orderType === 'order') return await persistGelato(db,job,remote,['submitting'])
          const remoteMethod=remote.shipment?.shipmentMethodUid || remote.shipmentMethodUid
          const [item] = remote.items || []
          if (remote.items?.length !== 1 || item.itemReferenceId !== job.order_item_id ||
              item.productUid !== input.variantId || item.quantity !== input.quantity ||
              remote.currency !== input.currency || (remoteMethod && remoteMethod !== input.shippingMethod) ||
              remote.shippingAddress?.country !== input.address.country ||
              remote.shippingAddress?.addressLine1 !== input.address.line1 ||
              remote.shippingAddress?.postCode !== input.address.postal_code ||
              remote.shippingAddress?.city !== input.address.city ||
              (remote.shippingAddress?.addressLine2 || '') !== (input.address.line2 || '') ||
              (remote.shippingAddress?.state || '') !== (input.address.state || '') ||
              remote.shippingAddress?.email !== input.recipient.email) {
            throw new HttpError(409,'provider_order_mismatch')
          }
          // Gelato's draft GET may omit shipment. Reapply the approved method
          // using its draft-only update before authorizing in that case.
          let remoteItemId = item.id
          if (!remoteMethod) {
            const refreshed=gelatoOrder(await provider.saveDraft({...input,customerReference:job.order_id,
              itemReference:job.order_item_id},remote.id),job)
            if (refreshed.orderType !== 'draft' || refreshed.items?.length !== 1 ||
                refreshed.items[0].itemReferenceId !== job.order_item_id ||
                refreshed.items[0].productUid !== input.variantId || refreshed.items[0].quantity !== input.quantity) {
              throw new HttpError(409,'provider_order_mismatch')
            }
            remoteItemId=refreshed.items[0].id
          }
          if (!remoteItemId) throw new HttpError(409,'provider_order_mismatch')
          submissionAttempted = true
          const converted = await provider.convertDraft(remote.id,remoteItemId,input.fileUrl)
          if (converted.orderType !== 'order') throw new HttpError(409,'fulfillment_reconciliation_required')
          return await persistGelato(db,job,converted,['submitting'])
        }
        submissionAttempted = true
        const result = await provider.submitOrder(input)
        const saved = await checked(db.from('catalog_fulfillment_jobs').update({ state: 'submitted',
          provider_order_id: result.id, provider_status: result.status }).eq('id', jobId).eq('state','submitting')
          .select('id,state,provider_status').maybeSingle(), 'fulfillment_already_claimed')
        return saved
      } catch (error) {
        if (!submissionAttempted) {
          await jobs(db).update({state:'approved'}).eq('id',jobId).eq('state','submitting')
          throw error
        }
        // When a response is lost, the supplier may already have the order.
        // Preserve the claim even if writing the reconciliation state also fails.
        await db.from('catalog_fulfillment_jobs').update({ state: 'reconciliation_required' })
          .eq('id', jobId).eq('state','submitting')
        throw new HttpError(409, 'fulfillment_reconciliation_required')
      }
    },
    async syncFulfillment({ jobId }) {
      const row = await checked(db.from('catalog_fulfillment_jobs').select('provider_order_id,provider_code,state,order_id').eq('id',jobId).maybeSingle(), 'job_missing')
      if (!row.provider_order_id || row.state !== 'submitted') throw new HttpError(409, 'fulfillment_not_eligible')
      const status = await adapter(row.provider_code).orderStatus(row.provider_order_id)
      if (status.id !== row.provider_order_id) throw new HttpError(502, 'provider_order_mismatch')
      const shipments=(status.shipments || []).map(shipment=>Object.fromEntries(
        ['carrier','number','url','estimate'].map(key=>[key,typeof shipment[key]==='string' ? shipment[key].slice(0,key==='url'?500:100) : null])
      ))
      const saved=await checked(db.from('catalog_fulfillment_jobs').update({provider_status:status.status,public_shipments:shipments})
        .eq('id',jobId).select('id,state,provider_status').single())
      const stage=fulfillmentStage(status.status)
      if(['partial','shipped','delivered'].includes(stage)) {
        const event=stage==='partial'?'shipped':stage;
        const order=await checked(db.from('orders').select('stripe_session_id').eq('id',row.order_id).single())
        const hash=createHash('sha256').update(JSON.stringify(shipments.map(s=>s.number || s.url).sort())).digest('hex').slice(0,20)
        const {notifyPrintOrder}=await import('../emails/orderPrintNotifications.server.js')
        await notifyPrintOrder(db,row.order_id,{event,eventKey:event+'/'+jobId+'/'+hash,
          testMode:order.stripe_session_id?.startsWith('cs_test_')}).catch(error=>console.error('[print order notification]',error?.code || error?.name))
      }
      return saved
    },
  }
}
