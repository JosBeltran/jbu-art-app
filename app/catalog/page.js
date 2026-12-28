import { Suspense } from 'react'
import { ARTWORK_KINDS, artworkKindLabel } from '@/lib/artworkIdentity'
import PrintsPage from '@/app/prints/page'
import { getCatalogData } from '@/lib/catalogData.server'
import { promotionalPageMetadata } from '@/lib/social/promotional.server'
import CatalogClient from './CatalogClient'
import CatalogHero from './CatalogHero'
import styles from './Catalog.module.css'

export const revalidate = 0

export async function generateMetadata({ searchParams }) {
  const query = await searchParams
  const language = query?.lang === 'en' || query?.lang === 'es' ? query.lang : undefined
  const prints = query?.prints === 'true'
  const meta = await promotionalPageMetadata(prints ? 'prints' : 'catalog', { language })
  if (!prints) {
    if (!ARTWORK_KINDS.includes(query?.kind)) return meta
    const title = artworkKindLabel(query.kind, (es, en) => language === 'en' ? en : es) + ' · JBU'
    const description = language === 'en' ? 'Explore the JBU collection by artistic discipline. Original works and limited editions.' : 'Explora la colección JBU por disciplina artística. Obras originales y ediciones limitadas.'
    return {...meta, title, description, openGraph: {...meta.openGraph, title, description}, twitter: {...meta.twitter, title, description}}
  }
  // Keep filtered catalog URLs shareable without duplicating the /prints SEO index.
  return {
    ...meta,
    alternates: { canonical: 'https://www.josuebeltranuresti.com/catalog' },
    openGraph: { ...meta.openGraph, url: 'https://www.josuebeltranuresti.com/catalog?prints=true' },
  }
}

export default async function CatalogPage({ searchParams }) {
  const params = await searchParams
  if(params?.prints==='true')return PrintsPage({searchParams:Promise.resolve(params)})
  const { orders, artworks, seriesNames, printArtworkIds, printImageMap, countryOptions } =
    await getCatalogData({ country: params?.country, printsOnly: params?.prints === 'true', artworkType: params?.type })

  return (
    <main className={styles.shell}>
      <Suspense><CatalogHero /></Suspense>
      <div className={styles.content}>
        <CatalogClient orders={orders} initialArtworks={artworks} seriesNames={seriesNames} printArtworkIds={printArtworkIds} printImageMap={printImageMap} countryOptions={countryOptions} />
      </div>
    </main>
  )
}

