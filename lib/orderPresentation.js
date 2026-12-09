export function orderItemKind(item) {
  if (item.commercial_kind) return item.commercial_kind
  if (item.physical_edition_unit_id) return 'LIMITED_EDITION'
  if (item.product_type_snapshot === 'OPEN_PRINT') return 'OPEN_EDITION'
  if (item.catalog_configuration_snapshot)
    return item.catalog_configuration_snapshot.editionType === 'LIMITED' ? 'LIMITED_EDITION' : 'OPEN_EDITION'
  if (item.product_type_snapshot === 'ORIGINAL' || (!item.product_type_snapshot && item.claim_token_snapshot))
    return 'ORIGINAL'
  if (item.product_type_snapshot === 'PRINT' || item.print_variant_id) return 'PRINT'
  return 'OTHER'
}

export function certificateEligible(item) {
  const kind = orderItemKind(item)
  return kind === 'ORIGINAL' || (kind === 'LIMITED_EDITION' && Boolean(item.physical_edition_unit_id || item.claim_token_snapshot))
}

export const openPrintOrder = items => items.length > 0 && items.every(item => orderItemKind(item)==='OPEN_EDITION')

export function orderPrintDetails(item) {
  const attrs=Object.fromEntries((item.catalog_configuration_snapshot?.attributes || []).map(({code,value})=>[code,value]))
  const print=item.print_options_snapshot || {}
  return [...new Set([item.print_size_snapshot || attrs.size,attrs.paper || attrs.material || print.paper,
    [attrs.frame_color,attrs.frame_material].filter(Boolean).join(' · ') || item.print_framing_snapshot || print.frame,
    attrs.jbu_border || attrs.border || print.border, item.print_finish_snapshot || attrs.finish].filter(Boolean))]
}

export function fulfillmentStage(status) {
  const code=String(status || '').toLowerCase().replace(/[^a-z]/g,'')
  return ({
    pendingreview:'awaiting', approved:'preparing', created:'preparing', passed:'preparing',
    inproduction:'production', inprogress:'production', printing:'production', printed:'ready', shippedpartially:'partial', readyforshipping:'ready', readytoship:'ready',
    shipped:'shipped', delivered:'delivered', onhold:'hold', failed:'exception',
    reconciliationrequired:'exception', canceled:'cancelled', cancelled:'cancelled',
  })[code] || 'awaiting'
}
