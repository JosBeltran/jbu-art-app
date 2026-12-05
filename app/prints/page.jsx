import { Suspense } from 'react'
import PrintLoadError, { PrintLoading } from './PrintLoadError'
import { getPublicPrintCollection } from '@/lib/publicPrintDiscovery.server'
import { promotionalPageMetadata } from '@/lib/social/promotional.server'
import PrintCollection from './PrintCollection'
import { PrintsHero } from '@/app/catalog/CatalogHero'
import styles from '@/app/catalog/Catalog.module.css'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ searchParams }) {
  const q = await searchParams
  return promotionalPageMetadata('prints', { language: q?.lang })
}

async function Collection({searchParams}) {
  const query = await searchParams
  const { options, countries, loadFailed, partial } = await getPublicPrintCollection(query?.country)
  return loadFailed ? <PrintLoadError /> : <PrintCollection options={options} countries={countries} partial={partial} />
}

export default function PrintsPage({ searchParams }) {
  return <main className={styles.shell}>
    <PrintsHero />
    <div className={styles.content}>
      <Suspense fallback={<PrintLoading />}>
        <Collection searchParams={searchParams} />
      </Suspense>
    </div>
  </main>
}
