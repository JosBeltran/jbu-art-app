'use client'

import { usePathname } from 'next/navigation'
import { Home, Grid, Information, Image as ImageIcon, Printer, User, ShoppingCart } from '@carbon/icons-react'
import { useCart } from '@/context/CartContext'
import { useI18n } from '@/components/I18nProvider'
import MobileBottomNav from './MobileBottomNav'
import { publicCollectionNavigation, usesCatalogHeader } from '@/lib/publicNavigation'

export default function PublicBottomNav() {
  const pathname = usePathname() || '/'
  const { cart, user } = useCart()
  const { t } = useI18n()
  const count = (cart || []).reduce((acc, item) => acc + (item.quantity || 1), 0)
  const accountHref = user ? '/profile' : '/login'

  const items = [
    { key: 'home', label: t('Inicio', 'Home'), icon: Home, href: '/', active: pathname === '/' || pathname === '/landing' },
    ...publicCollectionNavigation(t, { catalogOnly: usesCatalogHeader(pathname) }).filter(item => item.key !== 'catalog' || item.href.endsWith('PAINTING')).map(item => ({
      ...item,
      ...(item.key === 'catalog' ? {href: '/catalog', label: t('Obras', 'Artworks')} : {}),
      showPending: item.key === 'catalog' || item.key === 'prints',
      ...(item.key === 'collectors' ? { label: t('Galería', 'Gallery'), ariaLabel: item.label } : {}),
      icon: { catalog: Grid, prints: Printer, collectors: ImageIcon, about: Information }[item.key],
      active: item.key === 'catalog' ? pathname === '/catalog' || pathname.startsWith('/artwork') : pathname.startsWith(item.href),
    })),
    { key: 'account', label: user ? t('Mi espacio', 'My space') : t('Entrar', 'Sign in'), icon: User, href: accountHref, active: pathname.startsWith('/login') || pathname.startsWith('/signup') },
    {
      key: 'cart',
      label: t('Carrito', 'Cart'),
      icon: ShoppingCart,
      href: '/cart',
      badge: count,
      active: pathname.startsWith('/cart') || pathname.startsWith('/checkout'),
      ariaLabel: `${t('Carrito', 'Cart')}${count > 0 ? `, ${count}` : ''}`,
    },
  ]

  return <MobileBottomNav ariaLabel={t('Navegación principal', 'Main navigation')} items={items} />
}
