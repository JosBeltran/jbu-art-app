'use client'
import {useState} from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import {Button,InlineLoading,Select,SelectItem} from '@carbon/react'
import {I18nLanguageOverride,useI18n} from '@/components/I18nProvider'
import {useMarket} from '@/components/market/MarketProvider'
import {useShipping} from '@/components/shipping/ShippingProvider'
import {shareCountry,shareLanguage,sharedTemplatePath,templateMarket} from '@/lib/curation/shareMarket'
import {marketCurrency} from '@/lib/market'
import styles from './CurationEntry.module.css'
const WallSpace=dynamic(()=>import('@/components/prints/space/WallSpace'),{ssr:false,loading:()=> <InlineLoading />})
export default function CurationEntry({template=null,contextVariantId=null,initialCountry=null,initialLanguage=null}) {
  const {lang}=useI18n(),{country}=useMarket(),{globalCountries}=useShipping()
  const [selectedCountry,setSelectedCountry]=useState(shareCountry(initialCountry))
  const [selectedLanguage,setSelectedLanguage]=useState(shareLanguage(initialLanguage))
  const language=selectedLanguage || lang
  const t=(es,en)=>language==='en' ? en : es
  const [guestCopy,setGuestCopy]=useState(null)
  const [open,setOpen]=useState(true),[copied,setCopied]=useState(false),[copyError,setCopyError]=useState(false)
  const destination=template
    ? templateMarket(template.saved.composition,template.variants || [],selectedCountry,country).country
    : selectedCountry || country || (globalCountries.includes('MX')?'MX':globalCountries[0]) || 'MX'
  const countries=[...new Set([destination,...globalCountries,...(template?.variants || []).flatMap(row=>row.countries)])].sort()
  const countryLabel=new Intl.DisplayNames([language],{type:'region'})
  const sharingPath=template ? sharedTemplatePath(template.templateId,destination,language) : ''
  const shareUrl='https://www.josuebeltranuresti.com'+sharingPath
  const saveMarketControls=<>
    <Select id="curation-country" labelText={t('País de entrega','Delivery country')} value={destination}
      onChange={event=>{setSelectedCountry(event.target.value);setCopied(false)}}>
      {countries.map(code=><SelectItem key={code} value={code} text={countryLabel.of(code) || code} />)}
    </Select>
    <Select id="curation-language" labelText={t('Idioma','Language')} value={language}
      onChange={event=>{setSelectedLanguage(event.target.value);setCopied(false)}}>
      <SelectItem value="en" text="English" />
      <SelectItem value="es" text="Español" />
    </Select>
  </>
  const name=template?.saved.name || t('Tu espacio, tu curaduría','Your space, your collection')
  const image=template ? '/api/curation/templates/'+template.templateId+'/image?'+new URLSearchParams({country:destination,lang:language}) : null
  return <main className={styles.page}>
    <div className={styles.intro}><span className={styles.eyebrow}>{t('CURADURÍA · JBU','CURATE · JBU')}</span>
      <h1>{name}</h1><p>{template ? t('Una composición para inspirarte. Cambia los prints y su disposición; al guardar crearás tu propia copia privada.','A composition to inspire you. Change its prints and arrangement; saving creates your own private copy.') : t('Combina prints, elige un ambiente y encuentra la composición para tu espacio.','Combine prints, choose a room and find the arrangement for your space.')}</p>
      <div className={styles.actions}><Button onClick={()=>{setGuestCopy(null);setOpen(true)}}>{t('Editar composición','Edit composition')}</Button>
        <Button kind="tertiary" as={Link} href={contextVariantId ? '/prints/'+contextVariantId : '/prints'}>{t('Explorar los prints','Explore prints')}</Button>
        {template && <Button kind="ghost" onClick={async()=>{try{await navigator.clipboard.writeText(shareUrl);setCopied(true);setCopyError(false)}catch{setCopyError(true)}}}>{copied?t('Enlace copiado','Link copied'):t('Copiar enlace','Copy link')}</Button>}
        {template && <Button kind="ghost" as="a" href={'https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent(shareUrl)} target="_blank" rel="noopener noreferrer">Facebook</Button>}
        {!open && <Button kind="ghost" onClick={()=>{
          try {
            const draft=JSON.parse(localStorage.getItem('jbu_curate_copy:'+(template?.templateId || 'standalone')) || 'null')
            if(!draft)return
            setGuestCopy({...template,artworks:template?.artworks || [],saved:draft,variants:draft.variantOptions || template?.variants || []})
            if(shareCountry(draft.composition.country))setSelectedCountry(draft.composition.country)
            setOpen(true)
          } catch {setCopyError(true)}
        }}>{t('Abrir copia guardada en este dispositivo','Open copy saved on this device')}</Button>}
      </div>{copyError && <p role="status">{t('No se pudo copiar. Comparte la dirección de esta página.','Copy failed. Share this page address.')}</p>}
    </div>
    {image ? <img className={styles.scene} src={image} alt={name} fetchPriority="high" width="1200" height="630" /> : <div className={styles.empty}><p>{t('Visualiza tus prints juntos antes de elegir.','Visualize your prints together before choosing.')}</p><Link href="/prints">{t('Ver catálogo de prints','View print catalog')}</Link></div>}
    {open && <I18nLanguageOverride language={language}><WallSpace initial={(guestCopy || template) ? {artworkId:(guestCopy || template).saved.composition.sourceArtworkId} : null} variants={guestCopy?.variants || template?.variants || []} roomScenes={template?.roomScenes || null} savedSpace={guestCopy || template} country={destination} currency={marketCurrency(destination)} saveMarketControls={saveMarketControls} onClose={()=>setOpen(false)} /></I18nLanguageOverride>}
  </main>
}
