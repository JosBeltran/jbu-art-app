import CurationEntry from './CurationEntry'

export const metadata = {
  title: 'Curaduría — JBU',
  description: 'Combina prints, elige un ambiente y crea una composición para tu espacio.',
  openGraph: {title:'Curaduría — JBU',description:'Combina prints y crea una composición para tu espacio.',type:'website',url:'https://www.josuebeltranuresti.com/curation'},
  alternates: { canonical: '/curation' },
}

export default async function CurationPage({searchParams}) {
  const query=await searchParams
  return <CurationEntry initialCountry={query?.country || null} initialLanguage={query?.lang || null} />
}
