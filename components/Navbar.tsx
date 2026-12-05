'use client'

import NotificationBell from '@/components/notifications/NotificationBell'
import LogoJBU from '@/components/jbu/LogoJBU'
import { Suspense, useState, useEffect, useCallback } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import CatalogHeaderSearch from '@/components/nav/CatalogHeaderSearch'
import CatalogNavigationProgress from '@/components/nav/CatalogNavigationProgress'
import styles from '@/components/nav/StorefrontHeader.module.css'
import {useAccountAccess} from '@/components/account/useAccountAccess'

import { supabase } from '@/lib/supabaseClient'
import { useCart } from '@/context/CartContext'
import CartDrawer from '@/components/CartDrawer'
import { getUserLevelInfo } from '@/lib/userLevels'
import { useAppTheme } from '@/components/AppThemeProvider'
import { useI18n } from '@/components/I18nProvider'
import LanguageToggle from '@/components/LanguageToggle'
import MarketSelector from '@/components/market/MarketSelector'
import CurrencyToggle from '@/components/CurrencyToggle'
import { publicCollectionNavigation, usesCatalogHeader } from '@/lib/publicNavigation'


import {
  Header,
  HeaderName,
  HeaderNavigation,
  HeaderMenuItem,
  HeaderGlobalBar,
  HeaderGlobalAction,
  HeaderMenuButton,
  SideNav,
  SideNavItems,
  SideNavLink,
} from '@carbon/react'

import {
  ShoppingCart,
  User as UserIcon,
  Settings,
  Login,
  Grid,
  Information,
  Image as ImageIcon,
  Printer,
  Moon,
  Sun,
} from '@carbon/icons-react'

const HGA: any = HeaderGlobalAction

export default function Navbar({ storefront = false } = {}) {
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<any>(null)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)

  const { cart } = useCart()
  const { dark, toggleTheme } = useAppTheme()
  const { t } = useI18n()
  const pathname = usePathname()
  const access = useAccountAccess(user?.id)
  const catalogHeader = usesCatalogHeader(pathname)

  const itemCount = cart.reduce(
    (acc: number, item: any) => acc + (item.quantity || 1),
    0
  )

  /*
   * =========================================================
   * PROFILE
   * =========================================================
   */

  const loadProfileData = useCallback(
    async (userId: string, userEmail = '') => {
      if (!userId) {
        setProfile(null)
        return
      }

      try {
        const { data: profileById, error: profileError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .maybeSingle()

        if (profileError) {
          console.error('Navbar profile lookup failed:', profileError.code, profileError.message)
        }

        let profileData = profileById

        // Fallback anterior: algunas cuentas tienen el perfil asociado por email.
        if ((!profileData || !profileData.xp) && userEmail) {
          const { data: profileByEmail, error: emailError } = await supabase
            .from('profiles')
            .select('*')
            .ilike('email', userEmail)
            .maybeSingle()

          if (emailError) {
            console.error('Navbar profile email lookup failed:', emailError.code, emailError.message)
          }
          if (profileByEmail) profileData = profileByEmail
        }

        // No consultar public.users: el esquema de XP/roles varía entre migraciones.
        // El email administrativo ya se valida independientemente en este Navbar.
        const xpValue = profileData?.xp ?? profileData?.user_xp ?? 0
        setProfile(profileData ? { ...profileData, user_xp: xpValue } : null)
      } catch (error) {
        console.error(
          'Error cargando perfil:',
          error
        )
      }
    },
    []
  )

  /*
   * =========================================================
   * AUTH
   * =========================================================
   */

  useEffect(() => {
    let isMounted = true

    const initializeAuth = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession()

      const activeUser = session?.user || null

      if (!isMounted) return

      setUser(activeUser)

      if (activeUser) {
        await loadProfileData(
          activeUser.id,
          activeUser.email || ''
        )
      } else {
        setProfile(null)
      }

      if (isMounted) {
        setLoading(false)
      }
    }

    initializeAuth()

    const {
      data: authListener,
    } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        const activeUser =
          session?.user || null

        if (!isMounted) return

        setUser(activeUser)

        if (activeUser) {
          await loadProfileData(
            activeUser.id,
            activeUser.email || ''
          )
        } else {
          setProfile(null)
        }

        if (isMounted) {
          setLoading(false)
        }
      }
    )

    return () => {
      isMounted = false
      authListener?.subscription?.unsubscribe()
    }
  }, [loadProfileData])

  /*
   * =========================================================
   * USER / ROLE
   * =========================================================
   */

  const isAdmin = access.isAdmin

  const userXp =
    profile?.user_xp ||
    profile?.xp ||
    0

  const { currentLevel } =
    getUserLevelInfo(userXp)

  const levelTitle =
    currentLevel?.name ||
    (currentLevel as any)?.title ||
    t('Coleccionista', 'Collector')

  /*
   * =========================================================
   * PUBLIC NAVIGATION
   * =========================================================
   */

  const publicNavigation = publicCollectionNavigation(t, { catalogOnly: catalogHeader })
  const publicIcons = { catalog: Grid, prints: Printer, collectors: ImageIcon, about: Information }

  /*
   * =========================================================
   * ACTIVE ROUTE
   * =========================================================
   */

  const isActive = (href: string) => {
    if (href === '/catalog') {
      return (
        pathname === '/catalog' ||
        pathname.startsWith('/artwork')
      )
    }

    return (
      pathname === href ||
      pathname.startsWith(`${href}/`)
    )
  }

  /*
   * =========================================================
   * MOBILE NAV
   * =========================================================
   */

  const closeMobileNav = () => {
    setIsMobileNavOpen(false)
  }

  /*
   * =========================================================
   * RENDER
   * =========================================================
   */

  return (
    <>
      <div className={storefront ? styles.storefront : "fixed left-0 z-50 w-full jbu-announcement-navbar"}>

        {/* ===================================================
            PRIMARY CARBON HEADER
            =================================================== */}

        <Header aria-label="JBU Art" className={catalogHeader ? styles.catalogHeader : undefined}>

          {/* Mobile menu button */}
          <div className="lg:hidden">
            <HeaderMenuButton
              aria-label={
                isMobileNavOpen
                  ? t('Cerrar menú', 'Close menu')
                  : t('Abrir menú', 'Open menu')
              }
              isActive={isMobileNavOpen}
              onClick={() =>
                setIsMobileNavOpen(
                  (current) => !current
                )
              }
            />
          </div>

          {/* Brand */}

          <HeaderName
            href="/"
            prefix=""
            className={catalogHeader ? styles.catalogBrand : undefined}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center' }}>
              <LogoJBU variant={catalogHeader ? "primary" : "neutral"} size={catalogHeader ? 96 : 22} title="JBU"
                className={catalogHeader ? styles.catalogLogo : undefined} />
            </span>
          </HeaderName>

          {/* =================================================
              DESKTOP NAVIGATION
              ================================================= */}

          {storefront ? <div className={styles.searchSlot}>
            <Suspense><CatalogHeaderSearch revealOnInteraction={catalogHeader} /></Suspense>
          </div> : <HeaderNavigation
            aria-label={t('Navegación principal', 'Main navigation')}
            className="hidden lg:flex"
          >
            {publicNavigation.map((item) => (
              <HeaderMenuItem
                key={item.href}
                href={item.href}
                isCurrentPage={isActive(
                  item.href
                )}
              >
                {item.label}
              </HeaderMenuItem>
            ))}
          </HeaderNavigation>}

          {/* =================================================
              GLOBAL ACTIONS
              Móvil: carrito · Escritorio: carrito · cuenta · idioma · tema
              ================================================= */}

          <HeaderGlobalBar>
            <MarketSelector />
            <NotificationBell userId={user?.id}/>
            {/* Cart */}

            <HGA
              aria-label={`${t('Ver carrito', 'View cart')}${
                itemCount > 0
                  ? `, ${itemCount} ${
                      itemCount === 1
                        ? t('artículo', 'item')
                        : t('artículos', 'items')
                    }`
                  : ''
              }`}
              tooltipAlignment="center"
              onClick={() =>
                setIsDrawerOpen(true)
              }
              className="relative"
            >
              <ShoppingCart size={20} />

              {itemCount > 0 && (
                <span
                  aria-hidden="true"
                  className="
                    absolute
                    top-1
                    right-1
                    flex
                    h-4
                    min-w-4
                    items-center
                    justify-center
                    rounded-full
                    bg-[var(--cds-support-error)]
                    px-1
                    text-[10px]
                    font-semibold
                    leading-none
                    text-[var(--cds-text-on-color)]
                  "
                >
                  {itemCount}
                </span>
              )}
            </HGA>

            {/* =================================================
                AUTHENTICATION
                ================================================= */}

            <div className="hidden lg:flex">
              {loading ? (
                <HGA
                  aria-label={t('Cargando cuenta', 'Loading account')}
                  disabled
                >
                  <UserIcon size={20} />
                </HGA>
              ) : !user ? (
                <HGA
                  aria-label={t('Iniciar sesión', 'Sign in')}
                  tooltipAlignment="center"
                  as="a"
                  href="/login"
                >
                  <Login size={20} />
                </HGA>
              ) : (
                <>
                  {(isAdmin || access.isArtist) && (
                    <HGA
                      aria-label={isAdmin ? t('Panel de administración', 'Admin panel') : t('Mi estudio','My studio')}
                      tooltipAlignment="center"
                      as="a"
                      href={isAdmin ? '/admin' : '/studio'}
                    >
                      <Settings size={20} />
                    </HGA>
                  )}

                  <HGA
                    aria-label={`${t('Mi espacio de coleccionista', 'My collector space')}: ${levelTitle}`}
                    tooltipAlignment="center"
                    as="a"
                    href="/profile"
                  >
                    <UserIcon size={20} />
                  </HGA>
                </>
              )}

              {isAdmin && <><LanguageToggle /><CurrencyToggle /></>}

              <HGA
                aria-label={dark ? t('Cambiar a modo claro', 'Switch to light mode') : t('Cambiar a modo oscuro', 'Switch to dark mode')}
                tooltipAlignment="center"
                onClick={toggleTheme}
                className="jbu-theme-toggle"
                title={dark ? t('Modo claro', 'Light mode') : t('Modo oscuro', 'Dark mode')}
              >
                {dark ? <Sun size={20} /> : <Moon size={20} />}
              </HGA>
            </div>
          </HeaderGlobalBar>
        </Header>
        {storefront && <nav className={styles.links} aria-label={t('Navegación principal', 'Main navigation')}>
          {publicNavigation.map(item => (
            <Link key={item.href} href={item.href} aria-label={item.label} aria-current={isActive(item.href) ? 'page' : undefined}>
              {item.label}
              {(item.key === 'catalog' || item.key === 'prints') && <CatalogNavigationProgress />}
            </Link>
          ))}
        </nav>}

        {/* ===================================================
            MOBILE PUBLIC NAVIGATION
            =================================================== */}
        <div className="lg:hidden">
          <SideNav
            aria-label={t('Navegación pública móvil', 'Mobile public navigation')}
            expanded={isMobileNavOpen}
            isChildOfHeader
            className="lg:hidden"
          >
            <SideNavItems>
              <div className="px-4 py-2">
                {isAdmin && <><LanguageToggle /><CurrencyToggle /></>}
              </div>

              {/* Public pages */}

              {publicNavigation.map((item) => (
                <SideNavLink
                  key={item.href}
                  href={item.href}
                  isActive={isActive(item.href)}
                  onClick={closeMobileNav}
                  className="jbu-hide-below-md"
                  renderIcon={publicIcons[item.key as keyof typeof publicIcons]}
                >
                  {item.label}
                </SideNavLink>
              ))}

              {/* =================================================
                  ACCOUNT
                  ================================================= */}

              {!loading && (
                <>
                  {user ? (
                    <SideNavLink
                      href="/profile"
                      className="jbu-hide-below-md"
                      renderIcon={UserIcon}
                      isActive={pathname.startsWith(
                        '/profile'
                      )}
                      onClick={closeMobileNav}
                    >
                      {t('Mi espacio de coleccionista', 'My collector space')}
                    </SideNavLink>
                  ) : (
                    <SideNavLink
                      href="/login"
                      className="jbu-hide-below-md"
                      renderIcon={Login}
                      isActive={pathname.startsWith(
                        '/login'
                      )}
                      onClick={closeMobileNav}
                    >
                      {t('Iniciar sesión', 'Sign in')}
                    </SideNavLink>
                  )}

                  {/* =================================================
                      ADMIN
                      ================================================= */}

                  {user && (isAdmin || access.isArtist) && (
                    <SideNavLink
                      href={isAdmin ? '/admin' : '/studio'}
                      renderIcon={Settings}
                      isActive={pathname.startsWith(
                        '/admin'
                      )}
                      onClick={closeMobileNav}
                    >
                      {isAdmin ? t('Administración', 'Admin') : t('Mi estudio','My studio')}
                    </SideNavLink>
                  )}
                </>
              )}

              <SideNavLink
                href="#"
                renderIcon={dark ? Sun : Moon}
                onClick={(event) => {
                  event.preventDefault()
                  toggleTheme()
                }}
              >
                {dark
                  ? t('Modo claro', 'Light mode')
                  : t('Modo oscuro', 'Dark mode')}
              </SideNavLink>
            </SideNavItems>
          </SideNav>
        </div>
      </div>
      {/* =====================================================
          CART DRAWER
          ===================================================== */}

      <CartDrawer
        isOpen={isDrawerOpen}
        onClose={() =>
          setIsDrawerOpen(false)
        }
      />
    </>
  )
}
