'use client'
import { createContext, useContext, useEffect, useState } from 'react'
import Link from 'next/link'
import { Button, Modal, Toggle } from '@carbon/react'
import { Analytics } from '@vercel/analytics/react'
import { useI18n } from '@/components/I18nProvider'
import { COOKIE_KEY, readCookieConsent, saveCookieConsent, syncCookieConsent } from '@/lib/cookieConsent'
import styles from './Consent.module.css'
// Keep the shared context typed for existing TypeScript consumers.
/** @type {import('react').Context<{consent: null | {analytics: boolean, marketing: boolean}, configure: () => void}>} */
const Context = createContext({ consent: null, configure: () => {} })
export const useCookieConsent = () => useContext(Context)
export function CookiePreferencesLink() {
  const { configure } = useCookieConsent(); const { t } = useI18n()
  return <Button kind="ghost" size="sm" className={styles.link} onClick={configure}>{t('Preferencias de cookies', 'Cookie preferences')}</Button>
}
export default function CookieConsent({ children }) {
  const { t } = useI18n()
  const [ready, setReady] = useState(false), [consent, setConsent] = useState(null)
  const [open, setOpen] = useState(false), [analytics, setAnalytics] = useState(false), [marketing, setMarketing] = useState(false), [temporary, setTemporary] = useState(false)
  useEffect(() => {
    setConsent(readCookieConsent()); setReady(true)
    const sync = (event) => {
      if (event.key !== COOKIE_KEY && event.key !== null) return
      const next = syncCookieConsent()
      setConsent(next); setTemporary(false)
    }
    window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync)
  }, [])
  function configure() { setAnalytics(consent?.analytics === true); setMarketing(consent?.marketing === true); setOpen(true) }
  function save(a, m) {
    const result = saveCookieConsent(a, m)
    setConsent(result.consent); setTemporary(!result.persisted); setOpen(false)
  }
  return <Context.Provider value={{ consent, configure }}>
    {children}
    {ready && consent?.analytics && <Analytics beforeSend={(event) => readCookieConsent()?.analytics === true ? event : null} />}
    {ready && !consent && !open && <section className={styles.banner} aria-label={t('Aviso de cookies', 'Cookie notice')}>
      <p>{t('Usamos cookies y tecnologías similares para que el sitio funcione correctamente, mejorar tu experiencia y, cuando corresponda, medir el uso del sitio. Puedes aceptar todas las cookies o configurar tus preferencias.', 'We use cookies and similar technologies to keep the site working, improve your experience and, where applicable, measure site usage. You can accept all cookies or configure your preferences.')} <Link href="/cookies">{t('Política de Cookies', 'Cookie Policy')}</Link></p>
      <div className={styles.actions}><Button size="sm" onClick={() => save(true, true)}>{t('ACEPTAR', 'ACCEPT')}</Button><Button size="sm" kind="secondary" onClick={configure}>{t('CONFIGURAR', 'CONFIGURE')}</Button><Button size="sm" kind="ghost" onClick={() => save(false, false)}>{t('SOLO NECESARIAS', 'NECESSARY ONLY')}</Button></div>
    </section>}
    <Modal open={open} modalHeading={t('Preferencias de cookies', 'Cookie preferences')} primaryButtonText={t('Guardar preferencias', 'Save preferences')} secondaryButtonText={t('Solo necesarias', 'Necessary only')} onRequestSubmit={() => save(analytics, marketing)} onSecondarySubmit={() => save(false, false)} onRequestClose={() => setOpen(false)} size="sm">
      <div className={styles.category}><strong>{t('Cookies necesarias · Siempre activas', 'Necessary cookies · Always active')}</strong><p>{t('Necesarias para autenticación, seguridad, carrito, sesión y funcionamiento básico del sitio.', 'Required for authentication, security, cart, session and basic site functionality.')}</p></div>
      <div className={styles.category}><Toggle id="cookie-analytics" labelText={t('Analítica', 'Analytics')} labelA={t('Inactiva', 'Off')} labelB={t('Activa', 'On')} toggled={analytics} onToggle={setAnalytics}/><p>{t('Nos ayudan a comprender cómo se utiliza el sitio para mejorar la experiencia.', 'Help us understand site usage to improve the experience.')}</p></div>
      <div className={styles.category}><Toggle id="cookie-marketing" labelText={t('Marketing opcional', 'Optional marketing')} labelA={t('Inactiva', 'Off')} labelB={t('Activa', 'On')} toggled={marketing} onToggle={setMarketing}/><p>{t('Permiten medir campañas y mostrar contenido relacionado con nuestros servicios cuando estas tecnologías estén implementadas.', 'Allow campaign measurement and related content when these technologies are implemented.')}</p></div>
      <Link href="/cookies" target="_blank" rel="noopener noreferrer">{t('Política de Cookies', 'Cookie Policy')}</Link>
      {temporary && <p role="status" className={styles.note}>{t('Tu elección se aplica a esta visita. El navegador no permite conservarla para la próxima.', 'Your choice applies to this visit. Your browser cannot keep it for the next one.')}</p>}
    </Modal>
  </Context.Provider>
}
