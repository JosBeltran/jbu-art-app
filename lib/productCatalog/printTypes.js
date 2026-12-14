import {customerPrintChoices} from './customerPrintConfiguration.js'

export const printTypeNames={
  poster:['Póster','Poster'],fineArt:['Fine Art','Fine Art'],canvas:['Lienzo','Canvas'],
  acrylic:['Acrílico','Acrylic'],metal:['Metal','Metal'],wood:['Madera','Wood'],other:['Otra impresión','Other print'],
}
const families={
  poster:'poster',framed_poster:'poster',mounted_framed_poster:'poster',
  fine_art_print:'fineArt',framed_fine_art:'fineArt',mounted_fine_art:'fineArt',mounted_framed_fine_art:'fineArt',
  canvas:'canvas',framed_canvas:'canvas',acrylic:'acrylic',metal:'metal',wood:'wood',
}
export function printType(row){
  const family=row.commercialFamily || row.previewGeometry?.visual?.family || row.productFamily
  return Object.hasOwn(families,family)?families[family]:'other'
}

export function printGroups(available,shown){
  const groups=new Map()
  for(const row of available){
    if(row.artworkId!==shown.artworkId)continue
    const key=printType(row)
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(row)
  }
  return groups
}

// Compare the visible face, even when suppliers label the same size differently.
export function closestPrint(rows,shown){
  const current=customerPrintChoices(shown)
  const a=shown.previewGeometry
  let best=null,highest=-1
  for(const row of rows){
    if(row.artworkId!==shown.artworkId)continue
    if(row.id===shown.id)return row
    const next=customerPrintChoices(row)
    const b=row.previewGeometry
    const sameSize=a?.widthMm>0 && a.heightMm>0 && b?.widthMm>0 && b.heightMm>0
      ? +a.widthMm===+b.widthMm && +a.heightMm===+b.heightMm
      : current.size && current.size===next.size
    const score=(sameSize?16:0)+(current.border && current.border===next.border?8:0)+
      (current.orientation && current.orientation===next.orientation?4:0)+
      (current.frame && current.frame===next.frame?2:0)+(current.framing===next.framing?1:0)
    if(score>highest){best=row;highest=score}
  }
  return best
}
