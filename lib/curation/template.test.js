import {test,expect} from 'bun:test'
import {editableTemplate,validComposition,shareLayout} from './template.js'
const id='013e2e19-e886-400e-9e69-4a2a8e498ff9'
const composition={version:1,sourceArtworkId:id,items:[{artworkId:id,variantId:id,geometry:{widthMm:210,heightMm:297},center:[.4,.5]}]}
test('la copia nunca conserva identidad ni propietario de la plantilla',()=>{const result=editableTemplate({id,created_by:'admin',name:'Sala',composition,photo_data:null});expect(result.saved.id).toBeUndefined();expect(result.saved.owner_id).toBeUndefined();result.saved.composition.items[0].center[0]=.9;expect(composition.items[0].center[0]).toBe(.4)})
test('preserva toda la configuración al abrir una copia',()=>{expect(editableTemplate({name:'Sala',composition,photo_data:null}).saved.composition).toEqual(composition)})
test('la escena completa mantiene proporciones en 1200 x 630',()=>{expect(shareLayout(1600,1000)).toEqual({width:1008,height:630,x:96,y:0})})
test('no publica una composición vacía o print sin variante',()=>{expect(validComposition(composition)).toBe(true);expect(validComposition({...composition,items:[]})).toBe(false);expect(validComposition({...composition,items:[{...composition.items[0],variantId:null}]})).toBe(false)})
test('no acepta ubicaciones inválidas',()=>{expect(validComposition({...composition,items:[{...composition.items[0],center:[2,.5]}]})).toBe(false)})
