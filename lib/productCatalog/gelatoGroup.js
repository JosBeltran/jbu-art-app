import {canvasFiles} from './canvasFiles.js'
import {randomUUID,createHash} from 'node:crypto'
import {notifyShipment} from './shipmentNotification.js'
import {HttpError} from '../certificates/adminAuth.server.js'
import {checked} from './service.js'
import {orderFulfillment,lineProvider} from './orderFulfillment.js'

const fail=code=>{throw new HttpError(409,code)}
const groups=db=>db.from('gelato_groups')
export async function readGroup(db,orderId){
  return checked(groups(db).select('state,quote,provider_order_id,shipping_method,updated_at').eq('order_id',orderId).maybeSingle())
}

export function gelatoLines(lines){
  const selected=lines.filter(line=>lineProvider(line)==='gelato')
  if(!selected.length)fail('fulfillment_not_eligible')
  return selected.map(line=>{
    const matches=line.mappings.filter(m=>m.provider==='gelato' && (!line.job || m.id===line.job.mapping_id))
    if(matches.length!==1 || !matches[0].uid || !Number.isSafeInteger(line.quantity) || line.quantity<1)
      fail('provider_variant_mismatch')
    return {itemReferenceId:line.id,productUid:matches[0].uid,quantity:line.quantity,configuration:matches[0].configuration || {}}
  }).sort((a,b)=>a.itemReferenceId.localeCompare(b.itemReferenceId))
}

function verify(remote,reference,id){
  if(typeof remote?.id!=='string' || !remote.id || remote.orderReferenceId!==reference || (id && remote.id!==id) ||
    !['order','draft'].includes(remote.orderType))fail('provider_order_mismatch')
  return remote
}

export async function groupAction(db,actor,provider,{orderId,action,quoteId,method},enabled){
  const group=await readGroup(db,orderId)
  const id=group?.provider_order_id
  const lookup=async()=>{
    if(id)return verify(await provider.getOrder(id),orderId,id)
    const found=await provider.findOrder(orderId)
    return found ? verify(await provider.getOrder(found.id),orderId,found.id) : null
  }
  async function record(remote,from){
    verify(remote,orderId,id)
    const state=remote.orderType==='draft'?'draft':'submitted'
    if(from==='submitted' && state!=='submitted')fail('provider_order_mismatch')
    await checked(groups(db).update({state,provider_order_id:remote.id,updated_at:new Date().toISOString()})
      .eq('order_id',orderId).eq('state',from).select('order_id').maybeSingle(),'fulfillment_already_claimed')
    if(state==='submitted')await syncGelatoGroup(db,provider,orderId,remote.id)
    return {state}
  }
  if(action==='check'){
    if(!group || group.state==='quoted')fail('gelato_reference_not_found')
    if(['creating','updating'].includes(group.state) && Date.parse(group.updated_at)>Date.now()-60000)
      fail('fulfillment_already_claimed')
    const remote=await lookup()
    if(!remote)fail('gelato_reference_not_found')
    return record(remote,group.state)
  }
  if(group && !['quoted','draft'].includes(group.state))fail('fulfillment_already_claimed')
  const order=await checked(db.from('orders').select('payment_status,payment_method,status,stripe_session_id,shipping_address,buyer_name,buyer_email,buyer_phone,charged_currency')
    .eq('id',orderId).single())
  const address=order.shipping_address
  const currency=order.charged_currency
  if(order.payment_status!=='PAID' || order.payment_method!=='stripe' || !/^cs_(test|live)_/.test(order.stripe_session_id) ||
    ['CANCELLED','SHIPPED','DELIVERED'].includes(order.status))fail('fulfillment_not_eligible')
  if(![address?.line1,address?.city,address?.postal_code,address?.country,currency].every(x=>typeof x==='string' && x.trim()))
    fail('fulfillment_destination_incomplete')
  const data=await orderFulfillment(db,orderId)
  const lines=gelatoLines(data.lines)
  if(action!=='quote' && data.lines.some(row=>lineProvider(row)==='gelato' && !row.job))fail('fulfillment_master_pending')
  const fingerprint=createHash('sha256').update(JSON.stringify([address,currency,lines])).digest('hex')
  if(action==='quote'){
    const result=await provider.quote({reference:orderId,lines,currency,destination:{...address,postalCode:address.postal_code,region:address.state}})
    const quote={...result,id:randomUUID(),fingerprint}
    if(group)await checked(groups(db).update({quote}).eq('order_id',orderId).eq('state',group.state)
      .select('order_id').maybeSingle(),'fulfillment_already_claimed')
    else await checked(groups(db).insert({order_id:orderId,quote}).select('order_id').single())
    return quote
  }
  const files=await canvasFiles(db,data.lines,action==='wrap')
  if(action==='wrap')return {queued:true}
  if([...files.values()].some(file=>file.state!=='ready'))fail('fulfillment_master_pending')
  if(!enabled)fail('gelato_drafts_disabled')
  if(!order.buyer_name?.trim() || !order.buyer_email?.trim())fail('fulfillment_destination_incomplete')
  if(!group || group.quote.id!==quoteId || group.quote.fingerprint!==fingerprint ||
    !group.quote.options.some(x=>x.method===method) || !(Date.parse(group.quote.expiresAt)>Date.now()))
    fail('quote_expired_or_mismatched')
  const update=action==='update'
  if(update!==Boolean(id))fail('fulfillment_already_claimed')
  const remote=await lookup()
  if(!update && remote)fail('gelato_reference_ambiguous')
  if(update && remote.orderType!=='draft')return record(remote,'draft')
  const paths=await checked(db.rpc('claim_gelato_group',{_actor:actor,_order:orderId,_quote:quoteId,
    _method:method,_update:update,_lines:lines,_address:address}))
  const from=update?'updating':'creating'
  let attempted=false
  try{
    const signed=await Promise.all(lines.map(async line=>{
      const file=files.get(line.itemReferenceId)
      const source=paths[line.itemReferenceId]
      if(file && (!file.storage_path || file.source_path!==source))fail('fulfillment_master_pending')
      const {signedUrl}=await checked(db.storage.from('print-masters').createSignedUrl(file?file.storage_path:source,86400))
      if(!signedUrl)fail('fulfillment_master_pending')
      return {...line,fileUrl:signedUrl}
    }))
    attempted=true
    const result=await provider.saveDraft({reference:orderId,customerReference:orderId,currency,address,
      recipient:{name:order.buyer_name,email:order.buyer_email,phone:order.buyer_phone},shippingMethod:method,lines:signed},id)
    return await record(result,from)
  }catch(error){
    // Never unlock POST after a lost response. Only an explicit lookup can bind the remote draft.
    if(attempted)fail('fulfillment_reconciliation_required')
    await checked(groups(db).update({state:group.state,attempted_at:update?group.updated_at:null})
      .eq('order_id',orderId).eq('state',from).select('order_id').single())
    throw error
  }
}

export async function syncGelatoGroup(db,provider,orderId,id){
  const status=await provider.orderStatus(id)
  if(status.id!==id)fail('provider_order_mismatch')
  const jobs=await checked(db.from('catalog_fulfillment_jobs').select('order_item_id').eq('order_id',orderId).eq('provider_code','gelato'))
  const clean=rows=>rows.map(row=>Object.fromEntries(['carrier','number','url','estimate'].map(key=>
    [key,typeof row[key]==='string'?row[key].slice(0,key==='url'?500:100):null])))
  const shipments=clean(status.shipments)
  const assigned=new Set()
  const perItem=jobs.map(job=>{
    const items=(status.itemStates || []).filter(line=>line.id===job.order_item_id)
    const packages=items.flatMap(item=>item.shipments)
    for(const pkg of packages)assigned.add(pkg.number || pkg.url)
    return {job,packages,status:items.length===1 ? items[0].status : status.status}
  })
  const unassigned=status.shipments.filter(pkg=>!assigned.has(pkg.number || pkg.url))
  for(const item of perItem){
    const {job}=item
    await checked(db.from('catalog_fulfillment_jobs').update({state:'submitted',provider_status:item.status,
      public_shipments:clean([...item.packages,...unassigned].slice(0,30))}).eq('order_id',orderId).eq('order_item_id',job.order_item_id).eq('provider_code','gelato').select('id').single())
  }
  await notifyShipment(db,orderId,orderId,status,shipments)
  return {status:status.status,shipments}
}
