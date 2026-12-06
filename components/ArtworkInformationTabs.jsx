'use client'

import { useEffect, useState } from 'react'
import { Tabs, TabList, Tab, TabPanels, TabPanel } from '@carbon/react'
import { useI18n } from '@/components/I18nProvider'
import styles from '../app/artwork/[sku]/ArtworkDetail.module.css'

const fragments = ['provenance', 'community']
const destinations = {provenance:0, authenticity:0, 'artwork-versions':0, 'artwork-provenance':0, 'artwork-registration':0, community:1, 'community-momentum':1}

export default function ArtworkInformationTabs({ provenance, community, communityInActions = false }) {
  const {t} = useI18n()
  const [selected,setSelected] = useState(0)
  const [communityVisited,setCommunityVisited] = useState(false)
  useEffect(()=>{
    let frame=0
    function sync() {
      const fragment=window.location.hash.slice(1)
      const recognized=Object.hasOwn(destinations,fragment)
      const index=recognized ? destinations[fragment] : 0
      setSelected(communityInActions && index === 1 ? 0 : index)
      if(index===1)setCommunityVisited(true)
      cancelAnimationFrame(frame)
      if(recognized)frame=requestAnimationFrame(()=>{
        const target=document.getElementById(fragment)||document.getElementById(fragments[index])
        target?.scrollIntoView({block:'start'})
      })
    }
    sync()
    window.addEventListener('hashchange',sync)
    window.addEventListener('popstate',sync)
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('hashchange',sync);window.removeEventListener('popstate',sync)}
  },[communityInActions])
  function select({selectedIndex}) {
    setSelected(selectedIndex)
    if(selectedIndex===1)setCommunityVisited(true)
    const url=new URL(window.location.href)
    url.hash=fragments[selectedIndex]
    // Routine tab changes replace the current entry and preserve country/discussion queries.
    window.history.replaceState(window.history.state,'',url)
  }
  return <section className={styles.informationTabs} aria-label={t('Información de la obra','Artwork information')}>
    <Tabs selectedIndex={communityInActions ? 0 : selected} onChange={select}>
      <TabList aria-label={t('Información de la obra','Artwork information')} activation="automatic">
        <Tab>{t('Proveniencia y autenticidad','Provenance & Authenticity')}</Tab>
        {!communityInActions && <Tab>{t('Impulso comunitario','Community Momentum')}</Tab>}
      </TabList>
      <TabPanels>
        <TabPanel><div id="provenance">{provenance}</div></TabPanel>
        {!communityInActions && <TabPanel><div id="community">{communityVisited ? community : null}</div></TabPanel>}
      </TabPanels>
    </Tabs>
  </section>
}
