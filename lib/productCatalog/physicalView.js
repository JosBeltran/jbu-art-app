// Only visual data crosses the public boundary. Prepared borders belong to the image.
const mm = value => {
  const match = String(value ?? '').match(/(?:^|[-_ ])(\d+(?:\.\d+)?)[- ]?(mm|cm)(?:$|[-_ ])/i)
  const n = match ? Number(match[1])*(match[2].toLowerCase()==='cm'?10:1) : Number(value)
  return n>0 && n<=100 ? n : null
}

export function physicalView(family,a={},profile,gelatoUid='') {
  if (!['acrylic','metal','canvas','framed_canvas'].includes(family)) return null
  const canvas = family.endsWith('canvas')
  const stretcher = a.canvas_frame || a.canvas_thickness_type || gelatoUid.match(/wood-fsc-(?:thick|slim|\d+-cm)/)?.[0]
  const properties = family==='metal' ? a.metallic_properties :
    a.acrylic_properties || gelatoUid.match(/_ap_(\d+-mm)_/)?.[1]
  const finish = String(a.finish || properties || '').toLowerCase()
  const side = a.canvas_wrap || a.wrap || a.side_finish
  return {
    family,
    depth:canvas ? mm(a.stretcher_depth_mm || stretcher) || ({'wood-fsc-thick':40,'wood-fsc-slim':20}[stretcher] || null)
      : mm(a.thickness_mm || properties),
    frameDepth:mm(profile?.depthMm),profile:mm(profile?.widthMm),
    side:['black','white','mirror','mirrored'].includes(side) ? side : null,
    matte:/matte?\b/.test(finish),brushed:finish.includes('brushed'),
    grain:/^(hor-grain|horizontal)$/.test(a.metallic_grain_direction) ? 'horizontal' :
      /^(ver-grain|vertical)$/.test(a.metallic_grain_direction) ? 'vertical' : null,
  }
}

export function outerSize(p) {
  const w=Number(p.widthMm),h=Number(p.heightMm)
  if(p.visual?.family!=='framed_canvas')return [w,h]
  if(p.exteriorWidthMm>w && p.exteriorHeightMm>h)return [+p.exteriorWidthMm,+p.exteriorHeightMm]
  const rim=p.visual.profile || Number(p.frameWidthMm) || 0
  return [w+2*rim,h+2*rim]
}

export function surfaceBox(p) {
  const [w,h]=outerSize(p)
  const x=(w-p.widthMm)/2,y=(h-p.heightMm)/2
  const rim=Math.min(x,y,p.visual.profile || Number(p.frameWidthMm) || Math.min(x,y))
  const depth=p.visual.family==='framed_canvas' ? p.visual.frameDepth : p.visual.depth
  // Oblique projection only on the return, never transform the front.
  const edge=Math.min((depth || 0)*.38,w*.07,h*.07)
  return {ratio:w/h,faceInset:100*y/h+'% '+100*x/w+'%',rimInset:100*rim/h+'% '+100*rim/w+'%',
    edgeX:100*edge/w+'%',edgeY:100*edge*.62/h+'%'}
}
