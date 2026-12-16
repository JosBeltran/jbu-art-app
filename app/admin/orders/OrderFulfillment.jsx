'use client'

import {useEffect,useState} from 'react'
import Link from 'next/link'
import {Button, Checkbox, InlineLoading, InlineNotification, Select, SelectItem, Stack, Tile} from '@carbon/react'
import {authHeaders} from '@/lib/authHeaders'
import {useI18n} from '@/components/I18nProvider'

async function request(operation,input) {
  const response=await fetch('/api/admin/product-catalog',{
    method:'POST',headers:{'Content-Type':'application/json',...await authHeaders()},
    body:JSON.stringify({operation,input}),
  })
  const result=await response.json()
  if (!response.ok) throw Object.assign(new Error(result.error), { reason: result.reason })
  return result
}

export default function OrderFulfillment({orderId}) {
  const {t}=useI18n()
  const [data,setData]=useState(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function load() {
    setBusy(true)
    setError('')
    try {setData(await request('orderFulfillment',{orderId}))}
    catch (err) {setError(err.message)}
    finally {setBusy(false)}
  }
  const groups=new Map()
  for (const line of data?.lines || []) {
    const provider=line.job?.provider_code || line.mappings[0]?.provider || line.suppliers[0]?.provider || ''
    groups.set(provider,[...(groups.get(provider) || []),line])
  }
  return <Stack gap={4}>
    <h3>{t('Producción y envío','Production and fulfillment')}</h3>
    <div><Button kind="tertiary" size="sm" disabled={busy} onClick={load}>
      {data?t('Actualizar preparación','Refresh fulfillment'):t('Ver preparación','View fulfillment')}
    </Button></div>
    {busy && <InlineLoading description={t('Consultando pedido…','Loading order…')}/>}
    {error && <InlineNotification lowContrast kind="error" title={t('No se pudo consultar','Could not load')} subtitle={error}/>}
    {data?.test && <p>{t('Pedido de prueba. La producción está bloqueada.','Test order. Production is blocked.')}</p>}
    {data && !data.lines.length && <p>{t('Este pedido no contiene prints POD.','This order has no POD prints.')}</p>}
    {[...groups].map(([provider,lines])=><Stack key={provider} gap={3}>
      <h4>{provider==='gelato'?'Gelato':provider==='prodigi'?'Prodigi':t('Proveedor pendiente','Provider pending')}</h4>
      {provider==='gelato' && <GelatoGroup key={data.gelato?.quote?.id || orderId} lines={lines} data={data} orderId={orderId} reload={load}/>}
      {lines.map(line=><FulfillmentLine key={line.id} line={line} data={data} reload={load}/>)}
    </Stack>)}
  </Stack>
}

function GelatoGroup({lines,data,orderId,reload}) {
  const {t,locale}=useI18n()
  const group=data.gelato
  const quote=group?.quote
  const [method,setMethod]=useState(group?.shipping_method || '')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [expired,setExpired]=useState(false)
  useEffect(()=>{
    if(!quote)return
    const timer=setTimeout(()=>setExpired(true),Math.max(0,Date.parse(quote.expiresAt)-Date.now()))
    return ()=>clearTimeout(timer)
  },[quote])
  const selected=quote?.options.find(option=>option.method===method) || quote?.options[0]
  const total=selected && quote.manufacturingMinor+selected.shippingMinor
  const paid=data.paidMinor
  const money=value=>value==null?'—':new Intl.NumberFormat(locale,{style:'currency',currency:data.currency || 'USD'}).format(value/100)
  const canvas=lines.filter(line=>line.canvas)
  const wrapLabels={pending:t('Por preparar','Pending'),unverified:t('Falta verificar la plantilla o revisión','Verify template or revision'),
    queued:t('En cola','Queued'),running:t('Procesando','Processing'),ready:t('Listo','Ready'),failed:t('Falló','Failed')}
  const prepared=lines.filter(line=>line.job && (!line.canvas || line.canvas.state==='ready')).length
  const units=lines.reduce((sum,line)=>sum+line.quantity,0)
  const locked=['creating','updating','submitted'].includes(group?.state)
  const draft=group?.state==='draft'
  const state=group?.state==='submitted'?t('En producción o envío','In fulfillment'):
    locked?t('Verificar en Gelato','Check in Gelato'):draft?t('Borrador creado','Draft created'):
      prepared===lines.length?t('Preparado','Prepared'):t('Preparación pendiente','Preparation pending')
  async function act(action){
    setBusy(true)
    setError('')
    try {
      await request('gelatoGroup',{orderId,action,confirm:true,quoteId:quote?.id,method:selected?.method})
      await reload()
    } catch(err) {
      setError(err.message)
      if(['create','update'].includes(action))await reload()
    } finally {setBusy(false)}
  }
  return <Tile><Stack gap={3}>
    <strong>{state} · {lines.length} {t('piezas','items')} · {units} {t('unidades','units')}</strong>
    <progress value={prepared} max={lines.length} aria-label={t('Preparación','Preparation')}/>
    <p>{prepared} {t('preparadas','prepared')} · {lines.length-prepared} {t('pendientes','pending')}</p>
    {canvas.length>0 && <>
      <strong>{t('Canvas · frente y archivo con laterales blancos','Canvas · front and file with white sides')}</strong>
      {canvas.map(({id,sku,canvas:{plan,state,error}})=><p key={id}>{sku} · {plan &&
        <>{plan.width} × {plan.height} → {plan.fileWidth} × {plan.fileHeight} mm · </>}
        {wrapLabels[state]} {error}</p>)}
      {!locked && canvas.some(line=>['pending','failed'].includes(line.canvas.state)) &&
        <Button size="sm" disabled={busy || lines.some(line=>!line.job)} onClick={()=>act('wrap')}>
          {t('Preparar archivos Canvas','Prepare Canvas files')}</Button>}
      {canvas.some(line=>['queued','running'].includes(line.canvas.state)) &&
        <p>{t('Pulsa Actualizar preparación para consultar el avance.','Click Refresh fulfillment to check progress.')}</p>}
    </>}
    <p>{t('Referencia JBU','JBU reference')} · {orderId}</p>
    {!data.draftsEnabled && <p>{t('Borradores de Gelato deshabilitados.','Gelato drafts disabled.')}</p>}
    {group?.provider_order_id && <p><a href="https://dashboard.gelato.com/orders" target="_blank" rel="noreferrer">Gelato</a> · {group.provider_order_id}</p>}
    <p>{t('Pagado por las piezas','Paid for items')} · {money(paid)} {data.allocated && t('(descuento prorrateado)','(prorated discount)')}</p>
    {selected && <>
      <Select id={'gelato-'+orderId} labelText={t('Envío','Shipping')} value={selected.method} disabled={locked || busy}
        onChange={event=>setMethod(event.target.value)}>
        {quote.options.map(option=><SelectItem key={option.method} value={option.method} text={option.method+' · '+money(option.shippingMinor)}/>)}
      </Select>
      <p>{t('Fabricación','Manufacturing')} {money(quote.manufacturingMinor)} · {t('Envío','Shipping')} {money(selected.shippingMinor)} · {t('Total proveedor','Supplier total')} {money(total)}</p>
      <p>{t('Margen estimado antes de comisiones y otros costos','Estimated margin before fees and other costs')} · {money(paid==null?null:paid-total)}
        {paid>0 && ' · '+((paid-total)*100/paid).toFixed(1)+'%'}</p>
      <p>{expired?t('Cotización vencida','Quote expired'):t('Vence','Expires')} · {new Date(quote.expiresAt).toLocaleString(locale)}</p>
    </>}
    <div>
      {!locked && <Button size="sm" kind="tertiary" disabled={busy} onClick={()=>act('quote')}>{t('Cotizar fabricación y envío','Quote manufacturing and shipping')}</Button>}
      {!locked && <Button size="sm" disabled={busy || !data.draftsEnabled || prepared!==lines.length || !selected || expired}
        onClick={()=>act(draft?'update':'create')}>{draft?t('Actualizar borrador en Gelato','Update Gelato draft'):t('Crear borrador en Gelato','Create Gelato draft')}</Button>}
      {(draft || locked) && <Button size="sm" kind="ghost" disabled={busy} onClick={()=>act('check')}>{t('Buscar o consultar en Gelato','Find or check in Gelato')}</Button>}
    </div>
    {busy && <InlineLoading description={t('Procesando grupo…','Processing group…')}/>}
    {error && <p role="alert">{({
      fulfillment_reconciliation_required:t('Respuesta sin confirmar. Espera un minuto y busca el borrador en Gelato.','Unconfirmed response. Wait a minute and check in Gelato.'),
      fulfillment_already_claimed:t('Acción en curso. Actualiza la preparación antes de continuar.','Operation in progress. Refresh fulfillment before continuing.'),
      quote_expired_or_mismatched:t('Vuelve a cotizar el grupo.','Request a new group quote.'),
      fulfillment_not_eligible:t('Revisa los maestros, las cantidades y la configuración de todas las piezas.','Check all masters, quantities and configurations.'),
      gelato_reference_not_found:t('Todavía no se encontró el borrador. Revisa la referencia en Gelato.','Draft not found yet. Check the reference in Gelato.'),
    })[error] || error}</p>}
    {[...new Map(lines.flatMap(line=>line.job?.public_shipments || []).map(row=>[row.number || row.url,row])).values()].map((shipment,index)=><p key={index}>
      {[shipment.carrier,shipment.number,shipment.estimate].filter(Boolean).join(' · ')}
      {/^https:\/\//i.test(shipment.url || '') && <a href={shipment.url} target="_blank" rel="noreferrer"> {t('Rastrear','Track')}</a>}
    </p>)}
  </Stack></Tile>
}

function FulfillmentLine({line,data,reload}) {
  const {t,locale}=useI18n()
  const [quote,setQuote]=useState(null)
  const [method,setMethod]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [confirmed,setConfirmed]=useState(false)
  const job=line.job
  const quoteMethod=quote?.methods.find(option=>option.method===method)
  const approved=job?.approved_quote
  const approvedMethod=approved?.options?.methods?.find(option=>option.method===job.shipping_method)
  const landed=approved && approvedMethod ? approved.manufacturing_minor+approvedMethod.shippingMinor+(approved.tax_minor ?? 0) : null
  const money=(value,currency)=>value==null || !currency ? '—' :
    new Intl.NumberFormat(locale,{style:'currency',currency}).format(value/100)
  async function action(operation,input) {
    setBusy(true)
    setError('')
    try {
      const result=await request(operation,input)
      if (operation==='quoteFulfillment') {
        setQuote(result)
        setMethod(result.methods[0]?.method || '')
      } else {
        setQuote(null)
        setConfirmed(false)
        await reload()
      }
    } catch (err) {setError(err.reason || err.message)}
    finally {setBusy(false)}
  }
  const confirmedJob={jobId:job?.id,confirm:true}
  return <Tile><Stack gap={3}>
    <strong>{line.version || line.title} · {line.sku} × {line.quantity}</strong>
    {line.details.length>0 && <p>{line.details.join(' · ')}</p>}
    {!job && <>
      {line.mappings.length===0 && <p>{t('Falta una configuración de proveedor que coincida con la compra.','A provider configuration matching the purchase is required.')}</p>}
      {line.mappings.map(mapping=><Stack key={mapping.id} gap={2}>
        <p>{mapping.provider} · {mapping.uid}</p>
        {mapping.framedPlan===null && <p role="status">{t(
          'Falta confirmar la envoltura para este perfil y bastidor. No regeneres el maestro por este aviso.',
          'Wrap allowance for this frame and stretcher is unconfirmed. This warning does not require a new master.')}</p>}
        {mapping.framedPlan && <p>
          {t('Frente','Front')} {mapping.framedPlan.width} × {mapping.framedPlan.height} mm ·
          {' '}{t('Archivo','File')} {mapping.framedPlan.fileWidth} × {mapping.framedPlan.fileHeight} mm ·
          {' '}{mapping.framedPlan.minSourceDpi} DPI {t('mínimos de origen','minimum source')}
        </p>}
        <p>{mapping.linkedMaster?t('Maestro vinculado','Master linked'):t('Maestro sin vincular a esta configuración','Master not linked to this configuration')}</p>
        {!mapping.eligible && <p>{t('Configuración del proveedor pendiente de validación','Provider configuration requires validation')}</p>}
        {mapping.eligible && mapping.linkedMaster ? <div><Button size="sm" kind="tertiary" disabled={busy || mapping.framedPlan===null}
          onClick={()=>action('prepareFulfillment',{orderItemId:line.id,mappingId:mapping.id,confirm:true})}>
          {t('Preparar pieza','Prepare item')}
        </Button></div> : !line.legacy && mapping.provider==='gelato' && <div><Button size="sm" kind="tertiary" disabled={busy || mapping.framedPlan===null}
          onClick={()=>action('linkPaidMaster',{orderItemId:line.id,mappingId:mapping.id,confirm:true})}>
          {t('Validar maestro y preparar pieza','Validate master and prepare item')}
        </Button></div>}
      </Stack>)}
      {line.artworkId && <Link href={'/admin/prints?artwork='+encodeURIComponent(line.artworkId)+(line.printId?'&variant='+encodeURIComponent(line.printId):'')} target="_blank">
        {t('Subir o revisar el maestro en Artwork Prints','Upload or review the master in Artwork Prints')}
      </Link>}
      {line.legacy && <Link href={'/admin/orders/production?item='+line.id}>{t('Preparación del maestro','Master preparation')}</Link>}
    </>}
    {line.historical ? <p>{t('Costo unitario de referencia al vender','Reference unit cost at sale')} · {t('Fabricación','Manufacturing')} {money(line.historical.manufacturing_minor,line.historical.currency)} · {t('Envío','Shipping')} {money(line.historical.shipping_minor,line.historical.currency)}</p>
      : <p>{t('Sin costo histórico registrado','No historical cost recorded')}</p>}
    {job && <>
      <p>{job.provider_code} · {line.mappings.find(mapping=>mapping.id===job.mapping_id)?.uid} · {job.provider_status || (job.provider_code==='gelato'?t('Preparada','Prepared'):job.state)}</p>
      {job.provider_code==='gelato' && line.artworkId && <Link href={'/admin/prints?artwork='+encodeURIComponent(line.artworkId)+(line.printId?'&variant='+encodeURIComponent(line.printId):'')} target="_blank">
        {t('Revisar maestro en Artwork Prints','Review master in Artwork Prints')}
      </Link>}
      {job.provider_code!=='gelato' && <>
      {job.provider_order_id && <p>{job.provider_code} · {job.provider_order_id}</p>}
      {approved && <p>{t('Costo cotizado','Quoted cost')} · {t('Fabricación','Manufacturing')} {money(approved.manufacturing_minor,approved.currency)} · {t('Envío','Shipping')} {money(approvedMethod?.shippingMinor,approved.currency)} · {t('Vence','Expires')} {new Date(approved.expires_at).toLocaleString(locale)}</p>}
      {landed!=null && line.amountMinor!=null && approved.currency===line.currency &&
        <p>{t('Margen estimado de producto antes de comisiones y otros costos','Estimated product margin before fees and other costs')} · {money(line.amountMinor*line.quantity-landed,line.currency)}</p>}
      {['pending_review','approved'].includes(job.state) && <>
        <div><Button size="sm" kind="tertiary" disabled={busy} onClick={()=>action('quoteFulfillment',{jobId:job.id,currency:data.currency || 'USD'})}>
          {t('Cotizar fabricación y envío','Quote manufacturing and shipping')}
        </Button></div>
        {quote && <>
          <p>{t('Fabricación','Manufacturing')} · {money(quote.manufacturingMinor,quote.currency)}</p>
          <Select id={'pod-method-'+job.id} labelText={t('Método de envío','Shipping method')} value={method} onChange={e=>setMethod(e.target.value)}>
            {quote.methods.map(option=><SelectItem key={option.method} value={option.method} text={option.method+' · '+money(option.shippingMinor,quote.currency)}/>)}
          </Select>
          <div><Button size="sm" kind="tertiary" disabled={!quoteMethod || busy}
            onClick={()=>action('approveFulfillment',{jobId:job.id,quoteId:quote.id,shippingMethod:method,confirm:true})}>
            {t('Guardar cotización y método','Save quote and method')}
          </Button></div>
        </>}
        {job.state==='approved' && !data.test && data.submissionEnabled && <>
          <Checkbox id={'pod-confirm-'+job.id} labelText={t('Autorizo el envío a fabricación','I authorize manufacturing')} checked={confirmed}
            onChange={(_,event)=>setConfirmed(event.checked)}/>
          <div><Button size="sm" kind="danger" disabled={busy || !confirmed} onClick={()=>action('submitFulfillment',confirmedJob)}>
            {t('Autorizar producción','Authorize production')}
          </Button></div>
        </>}
      </>}
      </>}
      {job.provider_code!=='gelato' && job.state==='submitted' && <div><Button kind="ghost" size="sm" disabled={busy} onClick={()=>action('syncFulfillment',{jobId:job.id})}>
        {t('Consultar envío','Check shipment')}
      </Button></div>}
      {job.provider_code!=='gelato' && (job.public_shipments || []).map((shipment,index)=><p key={index}>{[shipment.carrier,shipment.number,shipment.estimate].filter(Boolean).join(' · ')}
        {/^https:\/\//i.test(shipment.url || '') && <> · <a href={shipment.url} target="_blank" rel="noreferrer">{t('Rastrear','Track')}</a></>}
      </p>)}
    </>}
    {busy && <InlineLoading description={t('Procesando…','Working…')}/>}
    {error && <InlineNotification lowContrast kind="error" title={t('Acción pendiente','Action incomplete')} subtitle={{
      fulfillment_master_pending:t('No se pudo validar un maestro para la configuración comprada.','A master could not be validated for the purchased configuration.'),
      missing:t('No se encontró un maestro para el Artwork Print de esta compra.','No master was found for the Artwork Print on this order.'),
      needs_validation:t('El maestro de este Artwork Print todavía no está validado.','The master for this Artwork Print has not been validated yet.'),
      dimensions:t('El tamaño del maestro no coincide con el papel comprado.','The master dimensions do not match the purchased paper.'),
      orientation:t('La orientación del maestro no coincide con la compra.','The master orientation does not match the purchase.'),
      canvas_aspect:t('La proporción en píxeles del maestro no coincide con el papel.','The master pixel aspect ratio does not match the paper.'),
      resolution:t('La resolución del maestro es inferior a la requerida por Gelato.','The master resolution is below Gelato’s requirement.'),
      supplier_areas:line.family==='framed_canvas' || line.mappings?.some(mapping=>/^framed[_-]canvas/.test(mapping.uid))
        ? t('No se pudo confirmar una única área de impresión con medidas para Gelato. Revisa la plantilla del lienzo enmarcado y los márgenes de envoltura. El tamaño frontal y el marco exterior no determinan el tamaño del archivo.',
          'A single dimensioned Gelato print area could not be confirmed. Check the framed canvas template and wrap allowances. The front and outer frame sizes do not determine the file size.')
        : t('No se pudo validar una única área de impresión de Gelato. Revisa si faltan áreas o medidas, o si hay varias áreas obligatorias.',
          'Could not validate a single Gelato print area. Check for missing areas or dimensions, or multiple required areas.'),
      supplier_area_geometry:t('El maestro no coincide con el área de impresión de Gelato.','The master does not match Gelato’s print area.'),
      derived_border:t('El borde incorporado al maestro no coincide con la configuración comprada.','The master’s embedded border does not match the purchased configuration.'),
      derived_fit:t('El encuadre del maestro no coincide con la configuración comprada.','The master fit does not match the purchased configuration.'),
    }[error] || error
    }/>}
  </Stack></Tile>
}
