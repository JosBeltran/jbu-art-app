import { InfoShell, InfoSections } from '../info/InfoPage'
import { productionTitle, productionText } from '@/lib/studio'
import { SITE_URL } from '@/lib/seo'

export const metadata = {
  title: 'Producción de prints · Print production | JBU',
  alternates: { canonical: SITE_URL + '/production' },
}

const sections = [
  {
    title: ['¿Original o impresión?', 'Original or print?'],
    paragraphs: [[
      'Josué Beltrán Uresti crea las obras originales de JBU. Un print reproduce la imagen de una obra en el soporte elegido. Un proveedor de impresión fabrica esa reproducción bajo demanda.',
      'Josué Beltrán Uresti creates the original JBU artworks. A print reproduces the image of a work on your chosen material. A print provider makes that reproduction on demand.',
    ]],
    action: { href: '/about', label: ['Conoce al artista', 'Meet the artist'] },
  },
  {
    title: ['¿Dónde se produce mi print?', 'Where is my print made?'],
    paragraphs: [[
      'El proveedor y el lugar de producción dependen de la presentación y del destino. Gelato produce solo las opciones asignadas a su red. Selecciona el país de entrega antes de comparar formatos, tamaños y acabados en el catálogo.',
      'The provider and production location depend on the format and destination. Gelato produces only the options assigned to its network. Select your delivery country before comparing formats, sizes and finishes in the catalogue.',
    ]],
    action: { href: '/prints', label: ['Elegir una impresión', 'Choose a print'] },
  },
]

export default function Production() {
  return <InfoShell label={['Estudio JBU', 'JBU Studio']} title={productionTitle} intro={productionText}>
    <InfoSections sections={sections} />
  </InfoShell>
}
