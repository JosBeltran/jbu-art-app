import {cookies} from 'next/headers'
import { Suspense } from 'react'
import JbuBrandLoader from '@/components/jbu/JbuBrandLoader'
import PrintLoadError from './PrintLoadError'
import { getPublicPrintCollection } from '@/lib/publicPrintDiscovery.server'
import { promotionalPageMetadata } from '@/lib/social/promotional.server'
import PrintCollection from './PrintCollection'
import PrintsHero from './PrintsHero'
import styles from '@/app/catalog/Catalog.module.css'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }) {
  const q = await searchParams
  return promotionalPageMetadata('prints', { language: q?.lang })
}

async function Collection({searchParams}) {
  const query = await searchParams
  const params=new URLSearchParams()
  for(const [key,value] of Object.entries(query || {}))params.set(key,Array.isArray(value)?value[0]:value)
  const currency=(await cookies()).get('jbu-currency')?.value
  const initial=await getPublicPrintCollection(params,currency,params.get('lang')).catch(error=>{
    console.error('[prints] First page failed',error.code || error.name)
    return null
  })
  return <main className={styles.shell}>
    <PrintsHero />
    <div className={styles.content}>
      {!initial ? <PrintLoadError /> : <PrintCollection key={initial.key + ':' + initial.partial} initial={initial} />}
    </div>
  </main>
}

export default function PrintsPage({ searchParams }) {
  return <Suspense fallback={<JbuBrandLoader />}>
    <Collection searchParams={searchParams} />
  </Suspense>
}
