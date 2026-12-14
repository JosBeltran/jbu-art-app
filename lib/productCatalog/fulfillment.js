import {notifyShipment} from './shipmentNotification.js'
import { HttpError } from '../certificates/adminAuth.server.js'
import {canvasFiles} from './canvasFiles.js'
import {groupAction,readGroup,syncGelatoGroup} from './gelatoGroup.js'
import {orderFulfillment,lineProvider} from './orderFulfillment.js'
import { checked } from './service.js'

export function productionEnabled(session) {
  return process.env.ENABLE_PRODUCT_PROVIDER_SUBMISSION === 'true' &&
    process.env.VERCEL_ENV === 'production' && Boolean(session?.startsWith('cs_live_'))
}

export function gelatoDraftEnabled() {
  return Boolean(process.env.GELATO_API_KEY) &&
    process.env.ENABLE_GELATO_DRAFTS === 'true' &&
    ['preview','production'].includes(process.env.VERCEL_ENV)
}

const jobs = db => db.from('catalog_fulfillment_jobs')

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
      await canvasFiles(db,data.lines)
      const gelato=data.lines.some(row=>lineProvider(row)==='gelato') ? await readGroup(db,orderId) : null
      return {...data,gelato,draftsEnabled:gelatoDraftEnabled(),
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
      if(context.provider==='gelato')throw new HttpError(409,'gelato_group_required')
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
      const job=await checked(jobs(db).select('provider_code').eq('id',jobId).single())
      if(job.provider_code==='gelato')throw new HttpError(409,'gelato_group_required')
      await checked(db.rpc('approve_catalog_fulfillment', { _actor: actor, _job: jobId, _quote: quoteId, _method: shippingMethod }))
      return { approved: true }
    },
    gelatoGroup: input=>groupAction(db,actor,adapter('gelato'),input,gelatoDraftEnabled()),
    async submitFulfillment({ jobId }) {
      const job = await checked(jobs(db).select('*').eq('id',jobId).maybeSingle(),'job_missing')
      const order = await checked(db.from('orders').select('stripe_session_id').eq('id',job.order_id).single())
      if (!productionEnabled(order.stripe_session_id)) throw new HttpError(409, 'provider_submission_disabled')
      const provider = adapter(job.provider_code)
      if(job.provider_code==='gelato')throw new HttpError(409,'gelato_group_required')
      const claimed = await checked(db.rpc('claim_catalog_fulfillment', { _actor: actor, _job: jobId }))
      let submissionAttempted = false
      try {
        const input = await providerInput(db,jobId,claimed)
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
      if(row.provider_code==='gelato'){
        const group=await readGroup(db,row.order_id)
        if(group?.state!=='submitted')throw new HttpError(409,'fulfillment_not_eligible')
        return syncGelatoGroup(db,adapter('gelato'),row.order_id,group.provider_order_id)
      }
      if (!row.provider_order_id || row.state !== 'submitted') throw new HttpError(409, 'fulfillment_not_eligible')
      const status = await adapter(row.provider_code).orderStatus(row.provider_order_id)
      if (status.id !== row.provider_order_id) throw new HttpError(502, 'provider_order_mismatch')
      const shipments=(status.shipments || []).map(shipment=>Object.fromEntries(
        ['carrier','number','url','estimate'].map(key=>[key,typeof shipment[key]==='string' ? shipment[key].slice(0,key==='url'?500:100) : null])
      ))
      const saved=await checked(db.from('catalog_fulfillment_jobs').update({provider_status:status.status,public_shipments:shipments})
        .eq('id',jobId).select('id,state,provider_status').single())
      await notifyShipment(db,row.order_id,jobId,status,shipments)
      return saved
    },
  }
}
