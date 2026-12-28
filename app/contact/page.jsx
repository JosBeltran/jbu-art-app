import { ARTIST_NAME, PERSON_SCHEMA, SITE_URL } from '@/lib/seo'
import { email, phone, whatsapp } from '@/lib/studio'
import Contact from './Contact'

export const metadata = {
  title: 'Contacto · Contact | Josué Beltrán Uresti',
  description: 'Estudio JBU · Monterrey, México. Originales, prints y colaboraciones. Studio enquiries, orders and collaborations.',
  alternates: { canonical: SITE_URL + '/contact' },
}

const schema = {
  '@context': 'https://schema.org',
  '@graph': [
    PERSON_SCHEMA,
    {
      '@type': 'Organization', '@id': SITE_URL + '/#jbu',
      name: 'JBU', url: SITE_URL, logo: SITE_URL + '/jbu-logo.png',
      description: metadata.description, address: PERSON_SCHEMA.address,
      member: { '@id': PERSON_SCHEMA['@id'], name: ARTIST_NAME },
      contactPoint: {
        '@type': 'ContactPoint', contactType: 'customer support',
        email, telephone: phone, url: whatsapp, availableLanguage: ['es', 'en'],
      },
    },
  ],
}

export default function Page() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
    <Contact />
  </>
}
