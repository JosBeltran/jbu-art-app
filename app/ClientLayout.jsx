'use client'

import { usePathname } from 'next/navigation'
import { Theme } from "@carbon/react";
import MarketProvider from '@/components/market/MarketProvider'
import ShippingProvider from '@/components/shipping/ShippingProvider'
import { CartProvider } from '@/context/CartContext';
import Navbar from "@/components/Navbar";
import AnnouncementBanner from '@/components/AnnouncementBanner';
import GoogleOneTap from '@/components/auth/GoogleOneTap';
import OAuthReturnHandler from '@/components/auth/OAuthReturnHandler';
import { AppThemeProvider, useAppTheme } from '@/components/AppThemeProvider';
import { I18nProvider } from '@/components/I18nProvider';
import { CurrencyProvider } from '@/components/CurrencyProvider';
import WelcomePromoClaimer from '@/components/promo/WelcomePromoClaimer';
import CookieConsent from '@/components/consent/CookieConsent';
import PublicBottomNav from '@/components/nav/PublicBottomNav';
import { usesCatalogHeader } from '@/lib/publicNavigation';

import GlobalFooter from './GlobalFooter'

function ThemedShell({ children }) {
  const pathname = usePathname();
  const { dark } = useAppTheme();
  const isAuthPage = pathname === '/login' || pathname === '/signup' || pathname === '/reset-password' || pathname === '/consent';
  const isAdminPage = pathname.startsWith('/admin');
  const isStorefront = pathname.startsWith('/artwork/') || pathname.startsWith('/prints/') || ['/', '/landing', '/catalog', '/prints', '/collectors-gallery', '/about'].includes(pathname);
  // El certificado se muestra limpio, sin navegación global (solo sus propias acciones).
  const isVerifyPage = pathname.startsWith('/verify');
  // El espacio del coleccionista tiene su propia cabecera y barra inferior.
  const isAccountPage = pathname === '/auctions' ||
    ['/profile', '/collection', '/offers', '/notifications', '/studio'].some(path => pathname === path || pathname.startsWith(`${path}/`));
  const isCurationPage = pathname === '/curation' || pathname.startsWith('/curation/');
  const showPublicHeader = !isCurationPage && !isAuthPage && !isAdminPage && !isVerifyPage && !isAccountPage;
  const showPublicBottomNav = !isCurationPage && !isAdminPage && !isVerifyPage && !isAccountPage;

  return (
    // El tema cambia entre 'g10' (claro) y 'g100' (oscuro) según la preferencia del usuario.
    <Theme theme={dark ? 'g100' : 'g10'} className={`min-h-screen flex flex-col ${isStorefront ? 'jbu-storefront-shell' : ''} ${usesCatalogHeader(pathname) ? 'jbu-catalog-header-shell' : ''}`} style={{ backgroundColor: 'var(--cds-background)', color: 'var(--cds-text-primary)' }}>
      <CookieConsent><CartProvider>
        {/* Termina el acceso con Google si el proveedor devuelve al usuario a otra pantalla. */}
        <OAuthReturnHandler />
        {isStorefront && <GoogleOneTap />}
        <WelcomePromoClaimer />

        {showPublicHeader && <AnnouncementBanner />}

        {showPublicHeader && <Navbar storefront={isStorefront} />}

        {/* Contenedor principal optimizado con tokens de Carbon */}
        <main
          className={`flex-1 ${showPublicHeader && !isAccountPage && !isStorefront ? 'jbu-below-header' : ''} ${showPublicBottomNav ? 'jbu-above-bottom-nav' : ''}`}
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            backgroundColor: 'var(--cds-background)'
          }}
        >
          {children}
        </main>
        {(showPublicHeader || isCurationPage) && <GlobalFooter />}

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
