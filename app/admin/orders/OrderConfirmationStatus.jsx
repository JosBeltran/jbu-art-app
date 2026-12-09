'use client'

import {useState} from 'react'
import {Button,InlineNotification,Stack} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import {authHeaders} from '@/lib/authHeaders'

export default function OrderConfirmationStatus({orderId}) {
  const {t,locale}=useI18n()
  const [info,setInfo]=useState(null)
  const [outcome,setOutcome]=useState('')
  const [error,setError]=useState(false)
  const [busy,setBusy]=useState(false)
  const endpoint='/api/admin/orders/'+encodeURIComponent(orderId)+'/confirmation'

  async function request(method) {
    const response=await fetch(endpoint,{method,headers:await authHeaders(),cache:'no-store'})
    const data=await response.json()
    if (!response.ok) throw new Error(data.error)
    return data
  }

  async function run(retry) {
    setBusy(true)
    setError(false)
    setOutcome('')
    try {
      if (retry) setOutcome((await request('POST')).status)
      setInfo(await request('GET'))
    } catch {
      setError(true)
      if (retry) setInfo(await request('GET').catch(()=>null))
    } finally {
      setBusy(false)
    }
  }

  const row=info?.notification
  const messages={
    accepted:t('Aceptado por Resend','Accepted by Resend'),
    disabled:t('Correo transaccional deshabilitado','Transactional email disabled'),
    test_email_disabled:t('Correo de prueba deshabilitado','Test email disabled'),
    not_eligible:t('El pedido no cumple las condiciones del correo de prints','Order is not eligible for the print confirmation'),
    already_sent_or_in_progress:t('La confirmación ya fue aceptada o está en curso','Confirmation was accepted or is in progress'),
  }

  return <Stack gap={3}>
    <h3>{t('Confirmación de compra','Purchase confirmation')}</h3>
    <div><Button size="sm" kind="tertiary" disabled={busy} onClick={()=>run(false)}>
      {t('Consultar estado del correo','Check email status')}
    </Button></div>
    {info && <>
      <p>{t('Destinatario','Recipient')} · {info.recipient || '—'}</p>
      <p>{row?.sent_at ? messages.accepted : row?.last_error ? t('Último intento fallido','Last attempt failed') : row
        ? t('Sin aceptación registrada','No acceptance recorded') : t('Sin intentos registrados','No send attempts recorded')}</p>
      {row && <p>{t('Intentos','Attempts')} · {row.attempt_count}
        {row.last_attempt_at && ' · '+new Date(row.last_attempt_at).toLocaleString(locale)}
        {row.last_error && ' · '+row.last_error}</p>}
      {row?.provider_message_id && <p>Resend · {row.provider_message_id}</p>}
      {row?.sent_at && <p>{t('Fecha de aceptación','Acceptance date')} · {new Date(row.sent_at).toLocaleString(locale)}</p>}
      {!row?.sent_at && <div><Button size="sm" kind="secondary" disabled={busy || !info.recipient} onClick={()=>run(true)}>
        {t('Reintentar confirmación','Retry confirmation')}
      </Button></div>}
    </>}
    {outcome && <p role="status">{messages[outcome]}</p>}
    {error && <InlineNotification lowContrast kind="error" title={t('No se pudo completar la consulta o el envío','Could not complete the request or send')}/>}
  </Stack>
}
