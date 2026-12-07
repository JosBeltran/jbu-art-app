import { ARTWORK_KINDS, artworkKindLabel } from './artworkIdentity.js'

export const COLLECTORS_GALLERY_PATH = '/collectors-gallery'

export function usesCatalogHeader(pathname) {
  return pathname === '/' || pathname === '/catalog' || pathname === '/prints'
}

export function publicCollectionNavigation(t, { catalogOnly = false } = {}) {
  const catalogs = [
    ...ARTWORK_KINDS.slice(0, 3).map(kind => ({ key: 'catalog', label: artworkKindLabel(kind, t), href: '/catalog?kind=' + kind })),
    { key: 'prints', label: t('Prints', 'Prints'), href: '/prints' },
    { key: 'catalog', label: artworkKindLabel('WORK_ON_PAPER', t), href: '/catalog?kind=WORK_ON_PAPER' },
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
  if (target.pathname !== pathname) return false
  if (pathname !== '/catalog') return true
  return new URLSearchParams(query).get('kind') === target.searchParams.get('kind')
}
