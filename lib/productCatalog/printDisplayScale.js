import {outerSize} from './physicalView.js'
// The product preview uses a 5:4 stage. Every size shares the same
// millimetres-to-display ratio, including mixed orientations.
export function printDisplayWidth(geometry, variants, { stageRatio = 1.25, fill = 88 } = {}) {
  const valid = item => Number.isFinite(item?.widthMm) && Number.isFinite(item?.heightMm) &&
    item.widthMm > 0 && item.heightMm > 0
  if (!valid(geometry)) return null
  const extent = [geometry, ...variants.map(row => row.previewGeometry)]
    .filter(valid)
    .map(outerSize)
    .reduce((largest, item) => Math.max(largest,item[0],stageRatio*item[1]),0)
  return fill * outerSize(geometry)[0] / extent
}
