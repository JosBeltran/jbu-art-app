export const COLLECTORS_GALLERY_PATH = '/collectors-gallery'

export function publicCollectionNavigation(t, { home = false } = {}) {
  const catalogs = [
    { key: 'catalog', label: home ? t('Originales', 'Originals') : t('Obras', 'Artworks'), href: '/catalog' },
    { key: 'prints', label: t('Prints', 'Prints'), href: '/prints' },
  ]
  if (home) return catalogs

  return [
    ...catalogs,
    { key: 'collectors', label: t('En su nuevo espacio', 'In Their New Home'), href: COLLECTORS_GALLERY_PATH },
    { key: 'about', label: t('Acerca de', 'About'), href: '/about' },
  ]
}
