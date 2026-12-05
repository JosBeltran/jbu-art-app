'use client'
import {useEffect,useState} from 'react'
import Link from 'next/link'
import {InlineLoading,InlineNotification,Button} from '@carbon/react'
import {useAccountAccess} from '@/components/account/useAccountAccess'
import {supabase} from '@/lib/supabaseClient'
import {useI18n} from '@/components/I18nProvider'
export default function ArtistGate({children}) {
  const {t}=useI18n(),[userId,setUserId]=useState(null)
  const access=useAccountAccess(userId)
  useEffect(()=>{let active=true;supabase.auth.getUser().then(({data})=>{if(active)setUserId(data.user?.id || '')});return()=>{active=false}},[])
  if(userId===null || access.loading)return <InlineLoading description={t('Verificando acceso al estudio…','Checking studio access…')}/>
  if(!access.isAdmin && !access.isArtist)return <><InlineNotification kind="info" hideCloseButton title={t('Acceso para artistas aprobados','Access for approved artists')}/><Button as={Link} href="/artist-apply">{t('Ver mi solicitud','View my application')}</Button></>
  return children
}