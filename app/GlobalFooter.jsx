'use client'

import { useI18n } from '@/components/I18nProvider'
import { useMarket } from '@/components/market/MarketProvider'
import { CookiePreferencesLink } from '@/components/consent/CookieConsent'
import LogoJBU from '@/components/jbu/LogoJBU'
import LanguageToggle from '@/components/LanguageToggle'
import MarketSelector from '@/components/market/MarketSelector'
import CurrencyToggle from '@/components/CurrencyToggle'
import { email, phone, whatsapp, productionTitle, productionText } from '@/lib/studio'
import s from './GlobalFooter.module.css'

export function StudioAddress() {
  const { t } = useI18n()
  return <address className={s.address}>
    <a href={'mailto:' + email}>{email}</a>
    <a href={whatsapp}>WhatsApp · {phone}</a>
    <span>{t('Monterrey, México', 'Monterrey, Mexico')}</span>
  </address>
}

export default function GlobalFooter() {
  const { t } = useI18n()
  const { country } = useMarket()
  const originals = ['/catalog', 'Originales', 'Originals']
  const prints = ['/prints', 'Fine Art Prints']
  const series = ['/#series', 'Colecciones y series', 'Collections & series']
  const curation = ['/curation', 'Curadurías', 'Curations']
  const support = ['/info/soporte', 'Atención al cliente', 'Customer support']
  const production = ['/production', 'Proceso de producción', 'Production process']
  // Only advertise formats confirmed for this market. The catalogue validates live stock.
  const formats = country === 'MX' ? [
    ['/prints?presentation=framed', 'Prints enmarcados', 'Framed prints'],
    ['/prints?presentation=canvas', 'Canvas'],
    ['/prints?presentation=acrylic', 'Acrílico', 'Acrylic'],
  ] : []
  const links = rows => rows.map(([href, es, en = es]) =>
    <a key={href} href={href}>{t(es, en)}</a>)
  const column = (title, rows) => <nav aria-label={title}><h2>{title}</h2>{links(rows)}</nav>

  return <footer id="jbu-footer" className={s.footer}>
    <nav className={s.quick} aria-label={t('Catálogo de arte', 'Art catalogue')}>
      {links([originals, prints, ...formats, series, curation])}
    </nav>
    <div className={s.grid}>
      <div className={s.brand}>
        <LogoJBU variant="primary" size={76} />
        <strong>Josué Beltrán Uresti</strong>
        <span>Contemporary Art</span>
        <p>{t('Obras originales e impresiones de arte desde Monterrey, México.', 'Original works and fine art prints from Monterrey, Mexico.')}</p>
      </div>
      {column(t('Explorar', 'Explore'), [originals, prints, series, curation,
        ['/catalog?sort=RECENT', 'Nuevas obras', 'New works']])}
      {column(t('Coleccionistas', 'Collectors'), [
        ['/como-funciona', 'Cómo comprar', 'How to buy'],
        ['/info/tracking', 'Seguir un pedido', 'Track an order'],
        ['/info/soporte', 'Envíos', 'Shipping'],
        ['/terms', 'Devoluciones', 'Returns'],
        ['/como-funciona#cuenta', 'Certificados digitales', 'Digital certificates'],
        ['/claim', 'Registrar una obra', 'Register an artwork'],
      ])}
      {column(t('Sobre JBU', 'About JBU'), [
        ['/about', 'El artista', 'The artist'], production,
        ['/collectors-gallery', 'En su nuevo hogar', 'In their new home'],
        ['/contact#projects', 'Colaboraciones', 'Collaborations'],
      ])}
      <div className={s.contact}>
        <h2>{t('Contacto', 'Contact')}</h2>
        <StudioAddress />
        {links([['/contact', 'Contactar al artista ↗', 'Contact the artist ↗'], support])}
      </div>
    </div>
    <section className={s.production}>
      <h2>{t(...productionTitle)}</h2>
      <div><p>{t(...productionText)}</p>
        <a href="/production">{t('Conoce el proceso', 'Explore the process')} →</a>
      </div>
    </section>
    <div className={s.base}>
      <small>© {new Date().getUTCFullYear()} JBU</small>
      <nav aria-label={t('Información legal', 'Legal information')}>
        {links([['/terms', 'Términos', 'Terms'], ['/privacy', 'Privacidad', 'Privacy'], ['/cookies', 'Cookies']])}
        <CookiePreferencesLink />
      </nav>
      <div className={s.region}><MarketSelector /><CurrencyToggle /><LanguageToggle /></div>
    </div>
  </footer>
}
