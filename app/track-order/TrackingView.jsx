'use client'
/* eslint-disable @next/next/no-img-element -- Order thumbnails use their paid snapshot URL. */
import {useEffect,useRef,useState} from 'react'
import {Button,InlineLoading,InlineNotification,TextInput,Tile} from '@carbon/react'
import {useCart} from '@/context/CartContext'
import {fineArtLineType} from '@/lib/productCatalog/commerce'
import {useI18n} from '@/components/I18nProvider'

const stages={
  awaiting:['Pendiente de producción','Awaiting fulfillment'],preparing:['En preparación','Preparing for production'],
  production:['En producción','In production'],ready:['Listo para enviar','Ready to ship'],
  partial:['Envío parcial','Partially shipped'],shipped:['Enviado','Shipped'],delivered:['Entregado','Delivered'],hold:['En espera','On hold'],
  exception:['En revisión','Under review'],cancelled:['Cancelado','Cancelled'],
}
export function TrackingDetails({order,confirmation=false}) {
  const {t,locale}=useI18n()
  const money=amount=>new Intl.NumberFormat(locale,{style:'currency',currency:order.currency,currencyDisplay:'code'}).format(amount)
  return <Tile style={{padding:'1.5rem',display:'grid',gap:'1rem'}}>
    <h2>{confirmation?t('Gracias por tu compra','Thank you for your purchase'):t('Tu pedido','Your order')}</h2>
    <strong>{t('Número de orden','Order number')} {order.id}</strong>
    {order.date && <time dateTime={order.date}>{new Date(order.date).toLocaleDateString(locale)}</time>}
    <p>{t('Pago confirmado','Payment confirmed')}</p>
    {['SHIPPED','DELIVERED','CANCELLED'].includes(order.status) &&
      <p>{t(...stages[order.status.toLowerCase()==='canceled'?'cancelled':order.status.toLowerCase()])}</p>}

    {confirmation && <p>{t('Aquí podrás consultar el avance de producción y envío.','Check this page for production and shipping updates.')}</p>}
    <ul style={{display:'grid',gap:'1rem',listStyle:'none'}}>
      {order.items.map(item=><li key={item.id} style={{display:'flex',gap:'1rem'}}>
        {item.image && <img src={item.image} alt="" width="72" height="72" style={{objectFit:'contain'}} referrerPolicy="no-referrer" />}
        <div><strong>{item.title}</strong>{item.version && item.version!==item.title && <p>{item.version}</p>}
          <p>{item.details.join(' · ')}</p><p>{item.quantity} × {money(item.price)}</p>
          {item.kind==='OPEN_EDITION' && <p>{[...new Set(item.stages.length ? item.stages : ['awaiting'])]
            .map(stage=>t(...stages[stage])).join(' · ')}</p>}
        </div>
      </li>)}
    </ul>
    <h3>{t('Envíos','Shipments')}</h3>
    {order.shipments.length ? <ul>{order.shipments.map((shipment,index)=><li key={index}>
      {[shipment.carrier,shipment.number].filter(Boolean).join(' · ')}
      {shipment.url && <> · <a href={shipment.url} target="_blank" rel="noreferrer">{t('Rastrear paquete','Track shipment')}</a></>}
      {shipment.estimate && <p>{t('Entrega estimada','Estimated delivery')} {shipment.estimate}</p>}
    </li>)}</ul> : <p>{t('Sin guía de envío confirmada.','Tracking information has not been confirmed yet.')}</p>}
    {order.discount>0 && <><p>Subtotal {money(order.subtotal)}</p>
      <p>{t('Descuento','Discount')} {order.code} −{money(order.discount)}</p></>}
    {order.shippingMinor!=null && <p>{t('Envío','Shipping')} {money(order.shippingMinor/100)}</p>}
    <strong>{t('Total pagado','Total paid')} {money(order.total)}</strong>
  </Tile>
}

export default function TrackingView({confirmation=false}) {
  const {t}=useI18n()
  const [result,setResult]=useState(null)
  const [loading,setLoading]=useState(false)
  const [link,setLink]=useState(null)
  const {removeFromCart}=useCart()
  const cleared=useRef(false)
  useEffect(()=>{
    if (!confirmation || cleared.current || !result?.order ||
        new URLSearchParams(location.search).get('clear_catalog')!=='1') return
    cleared.current=true
    for(const item of result.order.items)
      if (item.artworkId && item.variantId) removeFromCart(item.artworkId,fineArtLineType,item.variantId)
  },[confirmation,result,removeFromCart])
  async function lookup(body,signal) {
    const response=await fetch('/api/track-order',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),signal})
    return response.json()
  }
  useEffect(()=>{
    const token=new URLSearchParams(window.location.hash.slice(1)).get('access')
    if (!token) return
    const request=new AbortController()
    async function poll() {
      for(let i=0;i<8;i++){
        const data=await lookup({token},request.signal)
        if (request.signal.aborted)return
        setResult(data)
        if(data.order)setLink('/track-order#access='+token)
        if(data.status!=='pending')return
        await new Promise(resolve=>setTimeout(resolve,2000))
        if(request.signal.aborted)return
      }
    }
    poll().catch(()=>{if(!request.signal.aborted)setResult({error:'unavailable'})})
    return ()=>request.abort()
  },[])
  return <section style={{maxWidth:'50rem',margin:'2rem auto',padding:'0 1rem',display:'grid',gap:'1rem'}}>
    {result?.order ? <><TrackingDetails order={result.order} confirmation={confirmation}/>
      {confirmation && link && <Button as="a" href={link}>{t('Rastrear pedido','Track order')}</Button>}</> : <>
      <h1>{confirmation?t('Confirmando tu pedido','Confirming your order'):t('Rastrear pedido','Track your order')}</h1>
      {result?.status==='pending' && <p>{t('Estamos registrando tu pedido.','We’re recording your order.')}</p>}
      <form style={{display:'grid',gap:'1rem'}} onSubmit={async event=>{
        event.preventDefault()
        const values=Object.fromEntries(new FormData(event.currentTarget))
        setLoading(true)
        try {setResult(await lookup(values))} catch {setResult({error:'unavailable'})}
        finally {setLoading(false)}
      }}>
        <TextInput id="order-number" name="number" labelText={t('Número de orden','Order number')} required maxLength={36}/>
        <TextInput id="order-email" name="email" type="email" labelText={t('Correo utilizado en la compra','Email used at checkout')} required maxLength={254}/>
        <Button type="submit" disabled={loading}>{t('Consultar pedido','Look up order')}</Button>
      </form>
      {loading && <InlineLoading />}
      {result?.error && <InlineNotification kind="info" hideCloseButton
        title={result.error==='rate_limited' ? t('Espera unos minutos antes de volver a intentar.','Wait a few minutes before trying again.')
          : t('No pudimos consultar el pedido con estos datos.','We couldn’t look up an order with these details.')} />}
    </>}
  </section>
}
