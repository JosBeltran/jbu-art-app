import { getPrintArtwork, getPrintCommercial, getPrintScenes } from '@/lib/publicPrintDetail.server'
import CurationEntry from './CurationEntry'

export const metadata = {
  title: 'Curaduría — JBU',
  description: 'Combina prints, elige un ambiente y crea una composición para tu espacio.',
  openGraph: {title:'Curaduría — JBU',description:'Combina prints y crea una composición para tu espacio.',type:'website',url:'https://www.josuebeltranuresti.com/curation'},
  alternates: { canonical: '/curation' },
}

export default async function CurationPage({searchParams}) {
  const query=await searchParams
  let seed = null
  if (typeof query?.sku === 'string' && query.sku) {
    const artwork = await getPrintArtwork(query.sku)
    if (artwork?.allows_prints) {
      const { variants } = await getPrintCommercial(artwork.id)
      const selected = variants.find(row => row.id === query.variant) || variants[0]
      if (selected) seed = { variant:selected, variants, roomScenes:await getPrintScenes(artwork.id,variants,artwork.primary_image_url) }
    }
  }
  return <CurationEntry seed={seed} initialCountry={query?.country || null} initialLanguage={query?.lang || null} />
}
