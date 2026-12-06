import {test,expect} from 'bun:test'
import {publicCollectionNavigation,collectionLinkIsActive} from './publicNavigation'
import {artistArtworkFields} from './artistArtwork'
test('los cuatro catálogos reutilizan artworks y Prints conserva su destino',()=>{
  const destinations=publicCollectionNavigation((es,en)=>en,{catalogOnly:true}).map(item=>item.href)
  expect(destinations).toEqual(['/catalog?kind=PAINTING','/catalog?kind=PHOTOGRAPHY','/catalog?kind=SCULPTURE','/prints','/catalog?kind=WORK_ON_PAPER'])
})
test('solo está activo el enlace de la disciplina seleccionada',()=>{
  expect(collectionLinkIsActive('/catalog','kind=PHOTOGRAPHY','/catalog?kind=PHOTOGRAPHY')).toBe(true)
  expect(collectionLinkIsActive('/catalog','kind=PHOTOGRAPHY','/catalog?kind=PAINTING')).toBe(false)
  expect(collectionLinkIsActive('/prints','','/prints')).toBe(true)
})
test('el artista puede preparar esculturas y obras sobre papel sin cambiar estados comerciales',()=>{
  for(const kind of ['SCULPTURE','WORK_ON_PAPER']) {
    expect(artistArtworkFields.parse({title:'Obra',artwork_kind:kind,year:2026,base_price_mxn:0}).artwork_kind).toBe(kind)
  }
})
