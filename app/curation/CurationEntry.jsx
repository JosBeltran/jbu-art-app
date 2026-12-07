'use client'
import {useState} from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import {Button,InlineLoading} from '@carbon/react'
import {useI18n} from '@/components/I18nProvider'
import {useMarket} from '@/components/market/MarketProvider'
import {useShipping} from '@/components/shipping/ShippingProvider'
import styles from './CurationEntry.module.css'
const WallSpace=dynamic(()=>import('@/components/prints/space/WallSpace'),{ssr:false,loading:()=> <InlineLoading />})
export default function CurationEntry({template=null,contextVariantId=null}) {
  const {t}=useI18n(),{country}=useMarket(),{globalCountries}=useShipping()
  const [open,setOpen]=useState(true),[copied,setCopied]=useState(false),[copyError,setCopyError]=useState(false)
  const destination=country || (globalCountries.includes('MX')?'MX':globalCountries[0]) || 'MX'
  const name=template?.saved.name || t('Tu espacio, tu curaduría','Your space, your collection')
  const image=template ? '/api/curation/templates/'+template.templateId+'/image' : null
  return <main className={styles.page}>
    <div className={styles.intro}><span className={styles.eyebrow}>{t('CURADURÍA · JBU','CURATE · JBU')}</span>
      <h1>{name}</h1><p>{template ? t('Una composición para inspirarte. Cambia los prints y su disposición; al guardar crearás tu propia copia privada.','A composition to inspire you. Change its prints and arrangement; saving creates your own private copy.') : t('Combina prints, elige un ambiente y encuentra la composición para tu espacio.','Combine prints, choose a room and find the arrangement for your space.')}</p>
      <div className={styles.actions}><Button onClick={()=>setOpen(true)}>{t('Editar composición','Edit composition')}</Button>
        <Button kind="tertiary" as={Link} href={contextVariantId ? '/prints/'+contextVariantId : '/prints'}>{t('Explorar los prints','Explore prints')}</Button>
        {template && <Button kind="ghost" onClick={async()=>{try{await navigator.clipboard.writeText(window.location.href);setCopied(true);setCopyError(false)}catch{setCopyError(true)}}}>{copied?t('Enlace copiado','Link copied'):t('Copiar enlace','Copy link')}</Button>}
        {template && <Button kind="ghost" as="a" href={'https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent('https://www.josuebeltranuresti.com/curation/'+template.templateId)} target="_blank" rel="noopener noreferrer">Facebook</Button>}
      </div>{copyError && <p role="status">{t('No se pudo copiar. Comparte la dirección de esta página.','Copy failed. Share this page address.')}</p>}
    </div>
    {image ? <img className={styles.scene} src={image} alt={name} fetchPriority="high" width="1200" height="630" /> : <div className={styles.empty}><p>{t('Visualiza tus prints juntos antes de elegir.','Visualize your prints together before choosing.')}</p><Link href="/prints">{t('Ver catálogo de prints','View print catalog')}</Link></div>}
    {open && <WallSpace initial={template ? {artworkId:template.saved.composition.sourceArtworkId} : null} variants={template?.variants || []} roomScenes={template?.roomScenes || null} savedSpace={template} country={destination} onClose={()=>setOpen(false)} />}
  </main>
}
