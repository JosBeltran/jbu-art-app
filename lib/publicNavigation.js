export const COLLECTORS_GALLERY_PATH = '/collectors-gallery'

export function usesCatalogHeader(pathname) {
  return pathname === '/' || pathname === '/catalog' || pathname === '/prints'
}

export function publicCollectionNavigation(t, { catalogOnly = false } = {}) {
  const catalogs = [
    { key: 'catalog', label: catalogOnly ? t('Originales', 'Originals') : t('Obras', 'Artworks'), href: '/catalog' },
    { key: 'prints', label: t('Prints', 'Prints'), href: '/prints' },
  ]
  if (catalogOnly) return catalogs

  return [
    ...catalogs,
    { key: 'collectors', label: t('En su nuevo espacio', 'In Their New Home'), href: COLLECTORS_GALLERY_PATH },
    { key: 'about', label: t('Acerca de', 'About'), href: '/about' },
  ]
}
