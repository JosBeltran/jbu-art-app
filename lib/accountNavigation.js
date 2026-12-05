// One destination per personal activity. Existing collection panels stay intact.
export const accountSections = [
  { key:'profile', href:'/profile', es:'Mi perfil y XP', en:'My profile and XP', icon:'user' },
  { key:'collection', href:'/collection', es:'Mi colección', en:'My collection', icon:'image' },
  { key:'offers', href:'/offers', es:'Mis ofertas', en:'My offers', icon:'money' },
  { key:'curations', href:'/profile/curadurias', es:'Mis curadurías', en:'My curated spaces', icon:'image' },
  { key:'purchases', href:'/collection?tab=orders', es:'Mis compras', en:'My purchases', icon:'package' },
  { key:'auctions', href:'/auctions', es:'Mis subastas', en:'My auctions', icon:'timer' },
  { key:'boosts', href:'/profile/impulsos', es:'Mis aportaciones', en:'My contributions', icon:'rocket' },
  { key:'favorites', href:'/collection?tab=favorites', es:'Mis favoritos', en:'My favorites', icon:'favorite' },
  { key:'comments', href:'/profile/comentarios', es:'Mis comentarios', en:'My comments', icon:'chat' },
]
export function collectionTab(tab) {
  return tab === 'orders' ? 1 : tab === 'favorites' ? 2 : tab === 'certificates' ? 3 : 0
}
export function activeAccountSection(pathname, tab) {
  if (pathname === '/collection') return tab === 'orders' ? 'purchases' : tab === 'favorites' ? 'favorites' : 'collection'
  return accountSections.find(item => item.href.split('?')[0] === pathname)?.key || null
}
export const artistSections = [
  { key:'artworks', href:'/studio/artworks', es:'Inventario de obras', en:'Artwork inventory', icon:'image' },
  { key:'products', href:'/studio/products', es:'Productos', en:'Products', icon:'package' },
  { key:'studio', href:'/studio/product-studio', es:'Product Studio', en:'Product Studio', icon:'image' },
  { key:'payments', href:'/studio/payments', es:'Forma de pago', en:'Payment settings', icon:'money' },
]