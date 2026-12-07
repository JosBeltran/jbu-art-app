export const PRINT_MASTER_BUCKET = 'print-masters'
export const MAX_PRINT_SOURCE_BYTES = 50 * 1024 * 1024
export const PRINT_SOURCE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/tiff']
export const PRINT_DPI = 300

export const PRINT_ASSET_FAMILIES = [
  { id: 'iso-a', labels: ['Serie A — ISO 216', 'A series — ISO 216'], ratio: '√2:1' },
  { id: 'photo-3-2', labels: ['Fotografía — 3:2', 'Photography — 3:2'], ratio: '3:2' },
  { id: 'photo-4-3', labels: ['Fotografía — 4:3', 'Photography — 4:3'], ratio: '4:3' },
  { id: 'square', labels: ['Cuadrados — 1:1', 'Square — 1:1'], ratio: '1:1' },
  { id: 'classic', labels: ['Fotografía clásica — 5:4', 'Classic photography — 5:4'], ratio: '5:4' },
  { id: 'decorative', labels: ['Decorativos — 7:5', 'Decorative — 7:5'], ratio: '7:5' },
  { id: 'resin', labels: ['Resina — 17:11', 'Resin — 17:11'], ratio: '17:11' },
  { id: 'panoramic', labels: ['Panorámicos — 2:1', 'Panoramic — 2:1'], ratio: '2:1' },
]

function format(family, width, height, unit, label = `${width} × ${height} ${unit}`) {
  const mm = unit === 'in' ? [width, height].map(value => Number((value * 25.4).toFixed(4)))
    : [width, height].map(value => value * (unit === 'cm' ? 10 : 1))
  return {
    family, mm, unit, label, ratio: PRINT_ASSET_FAMILIES.find(group => group.id === family).ratio,
    orientations: width === height ? ['square'] : ['portrait', 'landscape'],
  }
}

export const PRINT_ASSET_SIZES = {
  A2: format('iso-a', 420, 594, 'mm', 'A2'),
  A1: format('iso-a', 594, 841, 'mm', 'A1'),
  A0: format('iso-a', 841, 1189, 'mm', 'A0'),
  A3: format('iso-a', 297, 420, 'mm', 'A3'),
  A4: format('iso-a', 210, 297, 'mm', 'A4'),
  '30X40CM': format('photo-4-3', 30, 40, 'cm'),
  '50X70CM': format('decorative', 50, 70, 'cm'),
  '30X30CM': format('square', 30, 30, 'cm'),
  '12X16IN': format('photo-4-3', 12, 16, 'in'),
  '20X30CM': format('photo-3-2', 20, 30, 'cm'),
  '30X45CM': format('photo-3-2', 30, 45, 'cm'),
  '40X60CM': format('photo-3-2', 40, 60, 'cm'),
  '60X90CM': format('photo-3-2', 60, 90, 'cm'),
  '50X50CM': format('square', 50, 50, 'cm'),
  '70X70CM': format('square', 70, 70, 'cm'),
  '60X80CM': format('photo-4-3', 60, 80, 'cm'),
  '40X50CM': format('classic', 40, 50, 'cm'),
  '55X85CM': format('resin', 55, 85, 'cm'),
  '40X80CM': format('panoramic', 40, 80, 'cm'),
}

export function canonicalPrintSize(size) {
  const raw=String(size || '').trim()
  const iso=raw.match(/^(A[0-4])(?:[^A-Z0-9]|$)/i)?.[1]
  if(iso)return iso.toUpperCase()
  const key=raw.split(/\s*[·|]/)[0].trim()
  const code=key.toUpperCase().replace(/\s/g,'').replace(/[×*]/g,'X')
  return Object.hasOwn(PRINT_ASSET_SIZES,code) ? code : null
}

