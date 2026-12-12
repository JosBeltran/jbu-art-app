export const COLLECTORS_GALLERY_PATH = '/collectors-gallery'

export function usesCatalogHeader(pathname) {
  return pathname === '/' || pathname === '/catalog' || pathname === '/prints'
}

export function publicCollectionNavigation(t, { catalogOnly = false } = {}) {
  const catalogs = [
    { key: 'catalog', label: t('Originales', 'Originals'), href: '/catalog' },
    { key: 'prints', label: t('L\u00e1minas', 'Prints'), href: '/prints' },
  ]
  if (catalogOnly) return catalogs

  return [
    ...catalogs,
    { key: 'collectors', label: t('En su nuevo espacio', 'In Their New Home'), href: COLLECTORS_GALLERY_PATH },
    { key: 'about', label: t('Acerca de', 'About'), href: '/about' },
  ]
}

export function collectionLinkIsActive(pathname, query, href) {
  const target = new URL(href, 'https://www.josuebeltranuresti.com')
  if (target.pathname === '/prints') return pathname === '/prints' || pathname.startsWith('/prints/')
  if (target.pathname === '/catalog' && !target.searchParams.has('kind')) {
    return pathname === '/catalog' || pathname.startsWith('/artwork/')
  }
  return target.pathname === pathname && new URLSearchParams(query).get('kind') === target.searchParams.get('kind')
}
