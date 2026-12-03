'use client'

import { usePathname } from 'next/navigation'
import { Theme } from "@carbon/react";
import MarketProvider from '@/components/market/MarketProvider'
import ShippingProvider from '@/components/shipping/ShippingProvider'
import { CartProvider } from '@/context/CartContext';
import Navbar from "@/components/Navbar";
import AnnouncementBanner from '@/components/AnnouncementBanner';
import OAuthReturnHandler from '@/components/auth/OAuthReturnHandler';
import { AppThemeProvider, useAppTheme } from '@/components/AppThemeProvider';
import { I18nProvider } from '@/components/I18nProvider';
import { CurrencyProvider } from '@/components/CurrencyProvider';
import WelcomePromoClaimer from '@/components/promo/WelcomePromoClaimer';
import CookieConsent from '@/components/consent/CookieConsent';
import PublicBottomNav from '@/components/nav/PublicBottomNav';

function ThemedShell({ children }) {
  const pathname = usePathname();
  const { dark } = useAppTheme();
  const isAuthPage = pathname === '/login' || pathname === '/signup' || pathname === '/reset-password' || pathname === '/consent';
  const isAdminPage = pathname.startsWith('/admin');
  const isStorefront = ['/', '/landing', '/catalog', '/prints', '/collectors-gallery', '/about'].includes(pathname);
  // El certificado se muestra limpio, sin navegación global (solo sus propias acciones).
  const isVerifyPage = pathname.startsWith('/verify');
  // El espacio del coleccionista tiene su propia cabecera y barra inferior.
  const isAccountPage = ['/profile', '/collection', '/offers','/notifications'].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const showNavbar = !isAuthPage && !isAdminPage && !isVerifyPage && pathname!=='/notifications';
  // El banner informativo va por encima del encabezado en todas las páginas públicas (incluida la portada).
  const showAnnouncement = !isAuthPage && !isAdminPage && !isVerifyPage;
  const showPublicBottomNav = !isAdminPage && !isVerifyPage && !isAccountPage;

  return (
    // El tema cambia entre 'g10' (claro) y 'g100' (oscuro) según la preferencia del usuario.
    <Theme theme={dark ? 'g100' : 'g10'} className={`min-h-screen flex flex-col ${isStorefront ? 'jbu-storefront-shell' : ''} ${pathname === '/' ? 'jbu-home-shell' : ''}`} style={{ backgroundColor: 'var(--cds-background)', color: 'var(--cds-text-primary)' }}>
      <CookieConsent><CartProvider>
        {/* Termina el acceso con Google si el proveedor devuelve al usuario a otra pantalla. */}
        <OAuthReturnHandler />
        <WelcomePromoClaimer />

        {showAnnouncement && <AnnouncementBanner />}

        {showNavbar && <Navbar storefront={isStorefront} />}

        {/* Contenedor principal optimizado con tokens de Carbon */}
        <main
          className={`flex-1 ${showNavbar && !isAccountPage && !isStorefront ? 'jbu-below-header' : ''} ${showPublicBottomNav ? 'jbu-above-bottom-nav' : ''}`}
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: 'var(--cds-background)'
          }}
        >
          {children}
        </main>

        {showPublicBottomNav && <PublicBottomNav />}

      </CartProvider></CookieConsent>
    </Theme>
  )
}

/** @param {{ children: import('react').ReactNode, initialLocales?: string[], initialLanguage?: string|null, initialCurrency?: string|null, initialDark?: boolean, initialCountry?: string|null }} props */
export default function ClientLayout({ children, initialLocales = [], initialLanguage = null, initialCurrency = null, initialDark = false, initialCountry = null }) {
  return (
    <I18nProvider initialLocales={initialLocales} initialLanguage={initialLanguage}>
      <ShippingProvider><MarketProvider initialCountry={initialCountry}><CurrencyProvider initialCurrency={initialCurrency}>
        <AppThemeProvider initialDark={initialDark}>
          <ThemedShell>{children}</ThemedShell>
        </AppThemeProvider>
      </CurrencyProvider></MarketProvider></ShippingProvider>
    </I18nProvider>
  )
}
