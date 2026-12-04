import { notFound } from 'next/navigation'
import { loadArtistBySlug, loadArtistWorks } from '@/lib/artistPublic.server'
import { aboutMetaTitle, aboutMetaDescription } from '@/lib/artistProfile'
import { SITE_URL, SHARE_IMAGE } from '@/lib/seo'
import ArtistProfile from './ArtistProfile'

export const revalidate = 0

async function getArtist(slug) {
  const artist = await loadArtistBySlug(slug)
  if (!artist) return null
  const works = await loadArtistWorks(artist.profile_id, { limit: 24 })
  return { artist, works }
}

export async function generateMetadata({ params }) {
  const { slug } = await params
  const artist = await loadArtistBySlug(slug)
  if (!artist) return { title: 'Artista | Estudio JBU' }

  const title = aboutMetaTitle(artist, 'es')
  const description = aboutMetaDescription(artist, 'es')
  const titleEn = aboutMetaTitle(artist, 'en')
  const descriptionEn = aboutMetaDescription(artist, 'en')
  const url = `${SITE_URL}/artist/${artist.slug}`
  const image = artist.profile_image_url || SHARE_IMAGE

  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'profile',
      url,
      siteName: artist.display_name,
      title: titleEn || title,
      description: descriptionEn || description,
      images: [{ url: image }],
    },
    twitter: {
      card: 'summary_large_image',
      title: titleEn || title,
      description: descriptionEn || description,
      images: [image],
    },
  }
}

export default async function ArtistPage({ params }) {
  const { slug } = await params
  const loaded = await getArtist(slug)
  if (!loaded) notFound()

  const { artist, works } = loaded
  const url = `${SITE_URL}/artist/${artist.slug}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url,
    name: aboutMetaTitle(artist, 'es'),
    mainEntity: {
      '@type': 'Person',
      '@id': `${url}#artist`,
      name: artist.display_name,
      ...(artist.profile_image_url ? { image: artist.profile_image_url } : {}),
      ...(artist.website_url ? { url: artist.website_url } : {}),
      ...(artist.instagram_url ? { sameAs: [artist.instagram_url] } : {}),
    },
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      <ArtistProfile artist={artist} works={works} />
    </>
  )
}
