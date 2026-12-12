'use client'

import {useState} from 'react'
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
      {lines.map(line=><FulfillmentLine key={line.id} line={line} data={data} reload={load}/>)}
    </Stack>)}
  </Stack>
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
        <p>{mapping.linkedMaster?t('Maestro vinculado','Master linked'):t('Archivo maestro pendiente','Awaiting master file')}</p>
        {!mapping.eligible && <p>{t('Configuración del proveedor pendiente de validación','Provider configuration requires validation')}</p>}
        {mapping.eligible && mapping.linkedMaster ? <div><Button size="sm" kind="tertiary" disabled={busy}
          onClick={()=>action('prepareFulfillment',{orderItemId:line.id,mappingId:mapping.id,confirm:true})}>
          {t('Preparar pieza','Prepare item')}
        </Button></div> : !line.legacy && mapping.provider==='gelato' && <div><Button size="sm" kind="tertiary" disabled={busy}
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
      <p>{job.provider_code} · {line.mappings.find(mapping=>mapping.provider===job.provider_code)?.uid} · {job.provider_status || job.state}</p>
      {job.provider_order_id && <p>{job.provider_code==='gelato'
        ? <a href="https://dashboard.gelato.com/orders" target="_blank" rel="noreferrer">Gelato</a>
        : job.provider_code} · {job.provider_order_id}</p>}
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
        {job.state==='approved' && job.provider_code==='gelato' && !job.provider_order_id && !job.gelato_create_attempted_at &&
          <div><Button size="sm" kind="secondary" disabled={busy || !data.draftsEnabled} onClick={()=>action('gelatoDraft',{...confirmedJob,create:true})}>
            {t('Crear borrador en Gelato','Create Gelato draft')}
          </Button></div>}
        {job.state==='approved' && job.provider_status==='draft' && <div>
          <Button size="sm" kind="tertiary" disabled={busy || !data.draftsEnabled}
            onClick={()=>action('gelatoDraft',{...confirmedJob,refresh:true})}>
            {t('Actualizar borrador en Gelato','Update Gelato draft')}
          </Button>
        </div>}
        {job.state==='approved' && !data.test && data.submissionEnabled &&
          (job.provider_code!=='gelato' || job.provider_status==='draft') && <>
          <Checkbox id={'pod-confirm-'+job.id} labelText={t('Autorizo el envío a fabricación','I authorize manufacturing')} checked={confirmed}
            onChange={(_,event)=>setConfirmed(event.checked)}/>
          <div><Button size="sm" kind="danger" disabled={busy || !confirmed} onClick={()=>action('submitFulfillment',confirmedJob)}>
            {t('Autorizar producción','Authorize production')}
          </Button></div>
        </>}
      </>}
      {job.provider_code==='gelato' && ['approved','submitting','reconciliation_required'].includes(job.state) &&
        <div><Button kind="ghost" size="sm" disabled={busy} onClick={()=>action('gelatoDraft',confirmedJob)}>
          {t('Buscar o consultar en Gelato','Find or check in Gelato')}
        </Button></div>}
      {job.state==='submitted' && <div><Button kind="ghost" size="sm" disabled={busy} onClick={()=>action('syncFulfillment',{jobId:job.id})}>
        {t('Consultar envío','Check shipment')}
      </Button></div>}
      {(job.public_shipments || []).map((shipment,index)=><p key={index}>{[shipment.carrier,shipment.number,shipment.estimate].filter(Boolean).join(' · ')}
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
      supplier_areas:t('Esta configuración de Gelato requiere varias áreas de impresión.','This Gelato configuration requires multiple print areas.'),
      supplier_area_geometry:t('El maestro no coincide con el área de impresión de Gelato.','The master does not match Gelato’s print area.'),
      derived_border:t('El borde incorporado al maestro no coincide con la configuración comprada.','The master’s embedded border does not match the purchased configuration.'),
      derived_fit:t('El encuadre del maestro no coincide con la configuración comprada.','The master fit does not match the purchased configuration.'),
    }[error] || error
    }/>}
  </Stack></Tile>
}
