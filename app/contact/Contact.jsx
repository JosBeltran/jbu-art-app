'use client'

import { StudioAddress } from '../GlobalFooter'
import { InfoShell, InfoSections, useBi } from '../info/InfoPage'
import { email } from '@/lib/studio'

export default function Contact() {
  const b = useBi()
  const topics = [
    ['Obras originales', 'Original artworks'],
    ['Fine Art Prints', 'Fine Art Prints'],
    ['Pedidos y envíos', 'Orders and shipping'],
    ['Colaboraciones', 'Collaborations'],
    ['Proyectos de interiorismo', 'Interior design projects'],
  ]
  return <InfoShell label={['Estudio JBU', 'JBU Studio']} title={['Contacto', 'Contact']}
    intro={['Josué Beltrán Uresti', 'Josué Beltrán Uresti']}>
    <StudioAddress />
    <div id="projects">
      <InfoSections sections={[{
        title: ['¿En qué podemos ayudarte?', 'How can we help?'],
        paragraphs: [['Si tienes una obra en mente, incluye su título. Para consultas de envío, indica el destino y, si ya compraste, el número de pedido.', 'For artwork enquiries, include the title. For shipping questions, tell us the destination and include your order number if you have one.']],
        items: topics.map(topic => [topic, <a key={topic[0]} href={'mailto:' + email + '?subject=' + encodeURIComponent(b(topic))}>{b(['Escribir al estudio', 'Email the studio'])} ↗</a>]),
        action: { href: '/info/tracking', label: ['Seguir un pedido', 'Track an order'] },
      }]} />
    </div>
  </InfoShell>
}
