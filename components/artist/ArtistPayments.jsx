'use client'
import {useEffect,useState} from 'react'
import {InlineLoading,InlineNotification,Tag} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import {authHeaders} from '@/lib/authHeaders'
import styles from './ArtistWorkspace.module.css'
export default function ArtistPayments(){
  const {t,locale}=useI18n(),[state,setState]=useState({loading:true,row:null,error:false})
  useEffect(()=>{let active=true;authHeaders().then(headers=>fetch('/api/artist/payments',{headers,cache:'no-store'})).then(async r=>{if(!r.ok)throw new Error();return r.json()}).then(data=>{if(active)setState({...data,loading:false,error:false})}).catch(()=>{if(active)setState({loading:false,row:null,error:true})});return()=>{active=false}},[])
  const row=state.row
  return <section className={styles.page}><h1>{t('Forma de pago','Payment settings')}</h1>
    {state.loading && <InlineLoading description={t('Cargando…','Loading…')}/>}{state.error && <InlineNotification kind="error" hideCloseButton title={t('No se pudo consultar la configuración de pagos.','Payment settings could not be loaded.')}/>}
    {!state.loading && !state.error && <><section className={styles.status}><h2>{t('Cobro de tus ventas','Sales payments')}</h2><Tag type="gray">{t('Stripe Connect pendiente','Stripe Connect pending')}</Tag><p>{t('Todavía no está habilitada la conexión de una cuenta bancaria ni el reparto automático de tus ventas.','Bank-account onboarding and automatic sales payouts are not enabled yet.')}</p></section>
      <section className={styles.status}><h2>{t('Renta del espacio','Space membership')}</h2>{row?<dl><dt>{t('Condición','Terms')}</dt><dd>{row.rent_exempt?t('Exenta de renta','Rent exempt'):t('Renta mensual','Monthly membership')}</dd><dt>{t('Importe mensual','Monthly amount')}</dt><dd>{new Intl.NumberFormat(locale,{style:'currency',currency:row.rent_currency || 'MXN'}).format(Number(row.rent_amount_minor || 0)/100)}</dd><dt>{t('Vigencia pagada','Paid through')}</dt><dd>{row.rent_paid_until?new Date(row.rent_paid_until).toLocaleDateString(locale):t('Sin periodo pagado','No paid period')}</dd></dl>:<p>{t('Aún no hay condiciones de renta registradas.','No membership terms have been recorded yet.')}</p>}
      <p>{t('El pago automático de renta todavía no está habilitado. La exención y vigencia las administra JBU.','Automatic membership payment is not enabled yet. JBU manages exemptions and paid periods.')}</p></section></>}
  </section>
}