'use client'

import EditorialCard from '@/components/catalog/EditorialCard'

import { CookiePreferencesLink } from '@/components/consent/CookieConsent'
import LogoJBU from '@/components/jbu/LogoJBU'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight } from '@carbon/icons-react'
import SeriesSections from '@/components/home/SeriesSections'
import HeroCarousel from '@/components/home/HeroCarousel'
import HomeAuctions from '@/components/auction/HomeAuctions'
import WelcomePromoModal from '@/components/promo/WelcomePromoModal'
import styles from './Landing.module.css'
import jbu from './LandingJBU.module.css'
import { useAppTheme } from '@/components/AppThemeProvider'
import { supabase } from '@/lib/supabaseClient'
import { useI18n, useLocalized } from '@/components/I18nProvider'
import CollectorGalleryInvitation from '@/components/collector-gallery/CollectorGalleryInvitation'
import LanguageToggle from '@/components/LanguageToggle'
import MarketSelector from '@/components/market/MarketSelector'
import CurrencyToggle from '@/components/CurrencyToggle'


/**
 * @param {{ heroSlides: any[], artworks: any[], sections?: any[], siteSettings?: object|null }} props
 */
export default function LandingClient({ heroSlides = [], artworks, sections = [], siteSettings = null }) {
  const { dark } = useAppTheme()
  const [session, setSession] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const { t } = useI18n()
  const L = useLocalized()

  useEffect(() => {
    let active = true

    const checkRole = async (user) => {
      if (!user) { if (active) setIsAdmin(false); return }
      const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
      if (active) setIsAdmin(['ADMIN', 'ADMINISTRADOR'].includes(String(data?.role || '').toUpperCase()) || user.email === 'josue.beltran.u@gmail.com')
    }
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session || null)
      void checkRole(data.session?.user)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (active) setSession(nextSession || null)
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void checkRole(nextSession?.user)
    })

    return () => {
      active = false
      listener?.subscription?.unsubscribe()
    }
  }, [])

  async function handleSignOut() {
    await supabase.auth.signOut()
    setSession(null)
  }

  return (
    <div className={`${styles.page} ${jbu.page} ${dark ? `${styles.dark} ${jbu.dark}` : ''}`}>
      {heroSlides.length > 0 && <HeroCarousel slides={heroSlides} />}

      <HomeAuctions />

      {sections.length > 0 && <SeriesSections sections={sections} dark={dark} />}

      {sections.length === 0 && artworks.length > 0 && (
        <section className={`${styles.featured} ${jbu.featured}`} aria-labelledby="featured-title">
          <div className={styles.sectionHead}>
            <h2 id="featured-title">{t('Destacadas', 'Featured')}</h2>
            <span className={styles.hint}>{t('Desliza →', 'Swipe →')}</span>
          </div>
          <div className={styles.scroller}>
            {artworks.map((artwork) => (
              <EditorialCard key={artwork.id} href={'/artwork/' + encodeURIComponent(artwork.sku)}
                title={L(artwork, 'title')} sku={artwork.sku} image={artwork.primary_image_url}
                context={[artwork.series, artwork.year].filter(Boolean).join(' · ')} heading="h3" />
            ))}
          </div>
        </section>
      )}

      <section className={jbu.intro} aria-labelledby="intro-title">
        <p className={jbu.label}>{t('El proyecto', 'The project')}</p>
        <div>
          <h1 id="intro-title" className={jbu.introTitle}>
            {t('Josué Beltrán Uresti — artista contemporáneo y creativo en Monterrey, México', 'Josué Beltrán Uresti — Contemporary Artist & Creative in Monterrey, Mexico')}
          </h1>
          <p className={jbu.introText}>
            {t(
              'Josué Beltrán Uresti es un artista contemporáneo y creativo con base en Monterrey, México, que trabaja entre pintura, técnica mixta, resina, dibujo y objetos de arte coleccionables. Su práctica explora la abstracción a través del color, la estructura, la textura y la experimentación con materiales. Este sitio oficial reúne obra original, piezas disponibles, colecciones y su procedencia documentada.',
              'Josué Beltrán Uresti is a contemporary artist and creative based in Monterrey, Mexico, working across painting, mixed media, resin, drawing and collectible art objects. His practice explores abstraction through color, structure, texture and material experimentation. This official website presents original artworks, available works, collections and their documented provenance.'
            )}
          </p>
          <p className={jbu.introText}>
            {t(
              'Explora obra original disponible directamente con el artista, con certificado digital de autenticidad y procedencia documentada. ',
              'Explore original artworks available directly from the artist, with digital certificates of authenticity and documented provenance. '
            )}
            <Link href="/catalog" style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '.25em' }}>
              {t('Ver obras disponibles', 'View available artworks')}
            </Link>
          </p>
          <p className={jbu.introText}>
            <Link href="/about" style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '.25em' }}>
              {t('Conocer al artista', 'Meet the artist')}
            </Link>
          </p>
        </div>
      </section>

      <Link href="/como-funciona" className={`${styles.manifesto} ${jbu.manifesto}`}>
        <p className={jbu.label}>{t('Cómo funciona', 'How it works')}</p>
        <p className={jbu.manifestoQuote}>{t('La pintura es un lugar de espera.', 'Painting is a place of waiting.')}</p>
        <ol className={jbu.process} aria-label={t('Proceso', 'Process')}>
          {[
            ['01', t('Descubre', 'Discover')],
            ['02', t('Colecciona', 'Collect')],
            ['03', t('Autenticidad', 'Authenticity')],
            ['04', t('Conecta', 'Connect')],
          ].map(([n, label]) => (
            <li key={n}><span>{n}</span>{label}</li>
          ))}
        </ol>
        <span className={`${styles.manifestoLink} ${jbu.manifestoLink}`}>
          {t('Conoce cómo funciona', 'See how it works')}
          <ArrowRight size={16} aria-hidden />
        </span>
      </Link>

      <section className={`${styles.catalog} ${jbu.catalog}`}>
        <p className={jbu.label}>{t('Catálogo', 'Catalog')}</p>
        <Link href="/catalog" className={`${styles.catalogLink} ${jbu.catalogLink}`}>
          <span>{t('Explorar obra abstracta y técnica mixta', 'Explore abstract & mixed-media works')}</span>
          <ArrowRight size={32} aria-hidden />
        </Link>
      </section>

      <CollectorGalleryInvitation />

      <footer className={styles.footer}>
        <div className={styles.footerBrand}>
          <LogoJBU variant="current" size={24} decorative className={styles.footerLogo} />
          <span className={styles.footerCopy}>© 2026 JBU · Monterrey, N.L.</span>
        </div>
        <nav className={styles.footerLinks} aria-label={t('Accesos de cuenta', 'Account links')}>
          {session ? (
            <button type="button" onClick={handleSignOut} className={styles.navButton}>
              {t('Cerrar sesión', 'Sign out')}
            </button>
          ) : (
            <Link href="/login">{t('Iniciar sesión', 'Sign in')}</Link>
          )}
          <Link href="/profile">{t('Coleccionista', 'Collector')}</Link>
          <Link href="/admin">{t('Admin', 'Admin')}</Link>
          <Link href="/info/soporte">{t('Soporte', 'Support')}</Link>
          <Link href="/collectors-gallery">{t('En su nuevo espacio', 'In Their New Home')}</Link>
          <Link href="/about">{t('Acerca de', 'About')}</Link>
          <Link href="/info/tracking">{t('Rastrear envío', 'Track order')}</Link>
          <Link href="/terms">{t('Términos', 'Terms')}</Link>
          <Link href="/privacy">{t('Privacidad', 'Privacy')}</Link>
          <Link href="/cookies">{t('Cookies', 'Cookies')}</Link>
          <CookiePreferencesLink />
          <MarketSelector />{isAdmin && <><LanguageToggle /><CurrencyToggle /></>}
        </nav>
      </footer>
      <WelcomePromoModal session={session} />
    </div>
  )
}
