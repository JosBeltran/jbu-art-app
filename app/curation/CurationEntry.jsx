'use client'
import {useEffect,useState} from 'react'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import dynamic from 'next/dynamic'
import {Button,Select,SelectItem} from '@carbon/react'
import {I18nLanguageOverride,useI18n} from '@/components/I18nProvider'
import {useMarket} from '@/components/market/MarketProvider'
import {supabase} from '@/lib/supabaseClient'
import {artworkPrintHref} from '@/lib/printRoutes'
import {templatePath,shareLanguage} from '@/lib/curation/template'
import JbuBrandLoader from '@/components/jbu/JbuBrandLoader'
import styles from './CurationEntry.module.css'
const WallSpace=dynamic(()=>import('@/components/prints/space/WallSpace'),{ssr:false,loading:()=> <JbuBrandLoader viewport />})
export default function CurationEntry({template=null,seed=null,contextVariantId=null,initialCountry=null,initialLanguage=null,detectedCountry=null}) {
  const router=useRouter()
  const {lang}=useI18n(),{country}=useMarket()
  const [selectedLanguage,setSelectedLanguage]=useState(shareLanguage(initialLanguage))
  const language=selectedLanguage || lang
  const t=(es,en)=>language==='en' ? en : es
  const [guestCopy,setGuestCopy]=useState(null)
  const [admin,setAdmin]=useState(false)
  const [view,setView]=useState(template ? 'shopping' : 'editor')
  const open=view!==null
  const shared=Boolean(template)
  useEffect(()=>{
    if(!shared)return
    let active=true
    supabase.rpc('is_jbu_admin').then(({data})=>{if(active)setAdmin(data===true)}).catch(()=>{})
    return ()=>{active=false}
  },[shared])
  const [copied,setCopied]=useState(false),[copyError,setCopyError]=useState(false)
  const shareUrl=template ? 'https://www.josuebeltranuresti.com'+templatePath(template.templateId) : ''
  const saveMarketControls=<>
    <Select id="curation-language" labelText={t('Idioma','Language')} value={language}
      onChange={event=>{setSelectedLanguage(event.target.value);setCopied(false)}}>
      <SelectItem value="en" text="English" />
      <SelectItem value="es" text="Español" />
    </Select>
  </>
  const name=template?.saved.name || t('Tu espacio, tu curaduría','Your space, your collection')
  const image=template ? '/api/curation/templates/'+template.templateId+'/image' : null
  function openEditor(nextView) {
    setGuestCopy(null)
    setView(nextView)
  }
  function exitEditor() {
    if (window.navigation?.canGoBack ?? window.history.length>1) {
      router.back()
      return
    }
    router.replace(seed ? artworkPrintHref(seed.variant.artworkSku,{
      variant:seed.variant.id,country:initialCountry,lang:language,
    }) : '/prints')
  }
  if (open) return <I18nLanguageOverride language={language}><WallSpace key={view} fullPage
    initial={(guestCopy || template) ? {artworkId:(guestCopy || template).saved.composition.sourceArtworkId} : seed ? {variant:seed.variant} : null}
    variants={guestCopy?.variants || template?.variants || seed?.variants || []} roomScenes={template?.roomScenes || seed?.roomScenes || null}
    savedSpace={guestCopy || template} country={country} requestedCountry={initialCountry} detectedCountry={detectedCountry}
    shoppingTemplate={view==='shopping'} canManageTemplate={shared ? admin : null} saveMarketControls={saveMarketControls}
    onExit={exitEditor} onClose={()=>setView(null)} /></I18nLanguageOverride>
  return <main className={styles.page}>
    <div className={styles.intro}><span className={styles.eyebrow}>{t('CURADURÍA · JBU','CURATE · JBU')}</span>
      <h1>{name}</h1><p>{template ? t('Compra los prints tal como aparecen aquí o ajusta la selección antes de pagar.','Shop the prints as shown or adjust the selection before checkout.') : t('Combina prints, elige un ambiente y encuentra la composición para tu espacio.','Combine prints, choose a room and find the arrangement for your space.')}</p>
      <div className={styles.actions}>
        <Button onClick={()=>openEditor(template?'shopping':'editor')}>{template ? t('Comprar esta selección','Shop this selection') : t('Editar composición','Edit composition')}</Button>
        {(!template || admin) && <Button kind="tertiary" as={Link} href={seed ? artworkPrintHref(seed.variant.artworkSku,{variant:seed.variant.id,country:initialCountry,lang:language}) : contextVariantId ? '/prints/'+contextVariantId : '/prints'}>{t('Explorar los prints','Explore prints')}</Button>}
        {template && admin && <>
          <Button kind="tertiary" onClick={()=>openEditor('editor')}>{t('Editar composición','Edit composition')}</Button>
          <Button kind="ghost" onClick={async()=>{try{await navigator.clipboard.writeText(shareUrl);setCopied(true);setCopyError(false)}catch{setCopyError(true)}}}>{copied?t('Enlace copiado','Link copied'):t('Copiar enlace','Copy link')}</Button>
          <Button kind="ghost" as="a" href={'https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent(shareUrl)} target="_blank" rel="noopener noreferrer">Facebook</Button>
        </>}
        {!template && <Button kind="ghost" onClick={()=>{
          try {
            const draft=JSON.parse(localStorage.getItem('jbu_curate_copy:standalone') || 'null')
            if(!draft)return
            setGuestCopy({artworks:[],saved:draft,variants:draft.variantOptions || []})
            setView('editor')
          } catch {setCopyError(true)}
        }}>{t('Abrir copia guardada en este dispositivo','Open copy saved on this device')}</Button>}
      </div>{copyError && <p role="status">{t('No se pudo copiar. Comparte la dirección de esta página.','Copy failed. Share this page address.')}</p>}
    </div>
    {image ? <img className={styles.scene} src={image} alt={name} fetchPriority="high" width="1200" height="630" /> : <div className={styles.empty}><p>{t('Visualiza tus prints juntos antes de elegir.','Visualize your prints together before choosing.')}</p><Link href="/prints">{t('Ver catálogo de prints','View print catalog')}</Link></div>}
  </main>
}
