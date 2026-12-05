'use client'

import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabaseClient'
import { getUserLevelInfo } from '@/lib/userLevels'
import { useI18n } from '@/components/I18nProvider'
import LanguageToggle from '@/components/LanguageToggle'
import MarketSelector from '@/components/market/MarketSelector'
import CurrencyToggle from '@/components/CurrencyToggle'
import { useAppTheme } from '@/components/AppThemeProvider'
import {
  Header,
  HeaderName,
  HeaderGlobalBar,
  HeaderGlobalAction,
  HeaderMenuButton,
  SideNav,
  SideNavItems,
  SideNavLink,
  SideNavDivider,
  InlineLoading
} from '@carbon/react'
import { User, Image as ImageIcon, Home, Logout, Money, Timer, Sun, Moon, Package, Rocket, Favorite, Chat, Settings, OverflowMenuHorizontal } from '@carbon/icons-react'
import styles from '../PanelLayout.module.css'
import collector from './CollectorLayout.module.css'
import NotificationBell from '@/components/notifications/NotificationBell'
import LogoJBU from '@/components/jbu/LogoJBU'
import MobileBottomNav from '@/components/nav/MobileBottomNav'
import {accountSections,artistSections,activeAccountSection} from '@/lib/accountNavigation'
import {useAccountAccess} from '@/components/account/useAccountAccess'

const DESKTOP_BREAKPOINT = '(min-width: 66rem)'

export default function AccountLayout({ children }) {
  const { t } = useI18n()
  const { dark, toggleTheme } = useAppTheme()
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isDesktop, setIsDesktop] = useState(false)
  const [isSideNavExpanded, setIsSideNavExpanded] = useState(false)
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const access = useAccountAccess(user?.id)
  const activeSection = activeAccountSection(pathname,searchParams.get('tab'))
  const icons = {user:User,image:ImageIcon,money:Money,timer:Timer,package:Package,rocket:Rocket,favorite:Favorite,chat:Chat}

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_BREAKPOINT)
    const syncNavigation = () => {
      setIsDesktop(media.matches)
      setIsSideNavExpanded(media.matches)
    }

    syncNavigation()
    media.addEventListener('change', syncNavigation)
    return () => media.removeEventListener('change', syncNavigation)
  }, [])

  useEffect(() => {
    if (!isDesktop) setIsSideNavExpanded(false)
  }, [pathname, isDesktop])

  useEffect(() => {
    async function checkAuthAndProfile() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        window.location.href = '/login'
        return
      }
      setUser(user)

      const [profileRes, userRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
        supabase.from('users').select('user_xp, display_name, full_name').eq('id', user.id).maybeSingle()
      ])

      const pData = profileRes.data || userRes.data || {}
      const xpValue = pData.xp ?? pData.user_xp ?? 0
      setProfile({ ...pData, user_xp: xpValue })
      setLoading(false)
    }

    checkAuthAndProfile()
  }, [])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    window.location.href = '/login'
  }

  if (loading) {
    return (
      <div className={styles.loading}>
        <InlineLoading description={t('Cargando espacio del coleccionista...', "Loading collector's space...")} />
      </div>
    )
  }

  const userXp = profile?.user_xp || 0
  const { currentLevel } = getUserLevelInfo(userXp)
  const levelTitle = currentLevel?.name || t('Coleccionista', 'Collector')
  const displayName = profile?.full_name || profile?.display_name || user?.email
  const isAdmin = access.isAdmin

  return (
    <div className={`${styles.shell} ${collector.shell}`}>
      <Header aria-label="JBU Collector Space" className={collector.header}>
        <HeaderMenuButton
          aria-label={isSideNavExpanded ? t('Cerrar menú', 'Close menu') : t('Abrir menú', 'Open menu')}
          isActive={isSideNavExpanded}
          onClick={() => setIsSideNavExpanded((expanded) => !expanded)}
          isCollapsible
        />
        <HeaderName href="/profile" prefix="" className={collector.brand}>
          <LogoJBU variant="primary" size={20} decorative />
          <span className={collector.brandLabel}>
          {t('Mi cuenta', 'My account')}</span>
        </HeaderName>
        <HeaderGlobalBar><MarketSelector/>
            <NotificationBell userId={user?.id}/>
          {isAdmin && <><LanguageToggle style={{ marginRight: '0.5rem' }} /><CurrencyToggle /></>}
          {(isAdmin || access.isArtist) && <HeaderGlobalAction as="a" href={isAdmin ? '/admin' : '/studio'} aria-label={isAdmin ? t('Administración','Administration') : t('Mi estudio','My studio')}><Settings size={20}/></HeaderGlobalAction>}
          <HeaderGlobalAction aria-label={dark ? t('Cambiar a modo claro', 'Switch to light mode') : t('Cambiar a modo oscuro', 'Switch to dark mode')} onClick={toggleTheme} title={dark ? t('Modo claro', 'Light mode') : t('Modo oscuro', 'Dark mode')}>
            {dark ? <Sun size={20} /> : <Moon size={20} />}
          </HeaderGlobalAction>
          <HeaderGlobalAction aria-label={t('Ir al catálogo', 'Go to catalog')} onClick={() => { window.location.href = '/catalog' }}>
            <Home size={20} />
          </HeaderGlobalAction>
          <HeaderGlobalAction aria-label={t('Cerrar sesión', 'Sign out')} onClick={handleLogout}>
            <Logout size={20} />
          </HeaderGlobalAction>
        </HeaderGlobalBar>
      </Header>

      <div className={styles.body}>
        {!isDesktop && isSideNavExpanded && (
          <button className={styles.backdrop} aria-label={t('Cerrar menú', 'Close menu')} onClick={() => setIsSideNavExpanded(false)} />
        )}
        <SideNav
          aria-label={t('Menú de cuenta', 'Account menu')}
          expanded={isSideNavExpanded}
          isPersistent={isDesktop}
          className={`${styles.sideNav} ${collector.sideNav}`}
          onOverlayClick={() => setIsSideNavExpanded(false)}
        >
          <SideNavItems>
            <div className={`${styles.userSummary} ${collector.userSummary}`}>
              <p className={collector.navKicker}>{t('Registro privado', 'Private registry')}</p>
              <p className={`${styles.userName} ${collector.userName}`}>{displayName}</p>
              <p className={`${styles.userLevel} ${collector.userLevel}`}>{t('Nivel', 'Level')} {currentLevel?.level ?? 1} · {levelTitle}</p>
            </div>
            {accountSections.map(item=><SideNavLink key={item.key} renderIcon={icons[item.icon]} href={item.href} isActive={activeSection===item.key}>{t(item.es,item.en)}</SideNavLink>)}
            <SideNavDivider />
            {(access.isArtist || isAdmin) && <>
              {artistSections.map(item=><SideNavLink key={item.key} renderIcon={icons[item.icon]} href={item.href} isActive={pathname===item.href}>{t(item.es,item.en)}</SideNavLink>)}
              <SideNavDivider />
            </>}
            {isAdmin && <SideNavLink renderIcon={Settings} href="/admin">{t('Administración','Administration')}</SideNavLink>}
            <SideNavLink renderIcon={Home} href="/catalog">
              {t('Explorar Catálogo', 'Explore Catalog')}
            </SideNavLink>
          </SideNavItems>
        </SideNav>

        <main className={`${styles.main} ${styles.accountMain} ${collector.main}`}>
          <div className={styles.content}>{children}</div>
        </main>
        <MobileBottomNav
          ariaLabel={t('Menú de cuenta', 'Account menu')}
          items={[
            { key: 'profile', label: t('Perfil', 'Profile'), icon: User, href: '/profile', active: activeSection === 'profile' },
            { key: 'collection', label: t('Colección', 'Collection'), icon: ImageIcon, href: '/collection', active: activeSection === 'collection' },
            { key: 'offers', label: t('Ofertas', 'Offers'), icon: Money, href: '/offers', active: pathname === '/offers' },
            { key: 'auctions', label: t('Subastas', 'Auctions'), icon: Timer, href: '/auctions', active: pathname === '/auctions' },
            { key: 'more', label: t('Más', 'More'), icon: OverflowMenuHorizontal, onClick:()=>setIsSideNavExpanded(value=>!value), expanded:isSideNavExpanded, active:isSideNavExpanded || !['profile','collection','offers','auctions'].includes(activeSection) },
          ]}
        />
      </div>
    </div>
  )
}
