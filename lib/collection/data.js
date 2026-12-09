// Shared read contract: both collector session and Admin expected-data preview.
// The caller owns authorization; this module never creates a privileged client.
export const ARTWORK_FIELDS = 'id,sku,title,title_en,medium,medium_en,technique,technique_en,primary_image_url,image_url,ownership_status,current_owner_id,pending_owner_id,certificate_hash,created_at'
export const CERTIFICATE_FIELDS = 'id,artwork_id,certificate_number,sku,status,issued_at,pdf_hash,claim_group_id'
export const ORDER_FIELDS = 'id,buyer_name,buyer_email,buyer_phone,shipping_address,status,total_amount_mxn,created_at,payment_method,payment_status,delivery_start,delivery_end,delivery_timezone'
export const FAVORITE_FIELDS = 'id,created_at,artworks(id,sku,title,title_en,primary_image_url,image_url,base_price_mxn,favorites_count)'

const OPTIONAL_ARTWORK_COLUMNS = new Set(['image_url', 'title_en', 'medium_en', 'technique_en', 'medium', 'technique', 'certificate_hash', 'favorites_count'])

// Retry only an explicitly missing optional artwork column. Never retry access errors
// with a privileged client, broaden SELECT, or remove ownership predicates.
export async function selectCompatibleArtworks(makeQuery, initialFields) {
  let fields = initialFields
  for (let attempt = 0; attempt <= OPTIONAL_ARTWORK_COLUMNS.size; attempt++) {
    const result = await makeQuery(fields)
    if (!result.error) return result
    const error = result.error
    const match = /column (?:[\w"]+\.)?"?([a-z_]+)"? does not exist/i.exec(error.message || '')
      || /Could not find the '([a-z_]+)' column of 'artworks'/i.exec(error.message || '')
    const missing = match?.[1]
    if (!['42703', 'PGRST204'].includes(error.code) || !missing || !OPTIONAL_ARTWORK_COLUMNS.has(missing)) return result
    const next = fields.replace(new RegExp(`(^|[,\\(])${missing}(?=[,\\)])`, 'g'), '$1').replace(/,,/g, ',').replace(/\(,/g, '(').replace(/,\)/g, ')').replace(/^,|,$/g, '')
    if (next === fields) return result
    fields = next
  }
  return { data: null, error: { code: 'optional_columns_unavailable' } }
}

export async function loadCollection(db, identity) {
  const warnings = []
  async function read(section, query, optionalCodes = []) {
    try {
      const { data, error } = await query
      if (error) {
        if (!optionalCodes.includes(error.code)) warnings.push({ section, code: error.code || 'query_failed' })
        return []
      }
      return data || []
    } catch { warnings.push({ section, code: 'request_failed' }); return [] }
  }
  const uid = identity.id
  const verifiedEmail=identity.email_confirmed_at ? String(identity.email || '').trim().toLowerCase() : ''
  const [artworks, ownedOrders, guestOrders, favorites, certificates, physicalCertificates, physicalUnits] = await Promise.all([
    read('artworks', selectCompatibleArtworks(fields => db.from('artworks').select(fields).or(`current_owner_id.eq.${uid},pending_owner_id.eq.${uid}`).order('created_at', { ascending: false }), ARTWORK_FIELDS)),
    identity.authAssociationVerified!==false
      ? read('orders', db.from('orders').select(ORDER_FIELDS).eq('buyer_user_id',uid).order('created_at',{ascending:false}))
      : Promise.resolve([]),
    verifiedEmail ? read('guest_orders',db.from('orders').select(ORDER_FIELDS)
      .is('buyer_user_id',null).eq('buyer_email',verifiedEmail).order('created_at',{ascending:false})) : Promise.resolve([]),
    read('favorites', selectCompatibleArtworks(fields => db.from('artwork_favorites').select(fields).eq('user_id', uid).order('created_at', { ascending: false }), FAVORITE_FIELDS)),
    read('certificates', db.from('certificates').select(CERTIFICATE_FIELDS).eq('owner_id', uid).order('issued_at', { ascending: false })),
    // Physical unit COAs are separate from artwork-level unique-original COAs.
    // A missing migration is optional during staged rollout; never broaden access.
    read('physical_certificates', db.from('physical_edition_certificates')
      .select('id,artwork_id,certificate_number,sku,status,issued_at,pdf_hash')
      .eq('owner_id', uid).order('issued_at', { ascending: false }), ['42P01', 'PGRST205']),
    typeof db.rpc === 'function'
      ? read('physical_editions', db.rpc('collector_physical_editions', { _collector: uid }), ['42883', 'PGRST202'])
      : Promise.resolve([]),

  ])
  const orders=[...new Map([...ownedOrders,...guestOrders].map(order=>[order.id,order])).values()]
    .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))
  const artworkIds = artworks.map(a => a.id)
  const orderIds = orders.map(o => o.id)
  // No tokens, administrative claim notes, internal provenance or immutable owner snapshots.
  const itemQueries = []
  if (artworkIds.length) itemQueries.push(read('claim_groups', db.from('order_items').select('id,artwork_id,claim_group_id,is_claimed').in('artwork_id', artworkIds)))
  if (orderIds.length) itemQueries.push(read('claim_groups', db.from('order_items').select('id,artwork_id,claim_group_id,is_claimed').in('order_id', orderIds)))
  const items = [...new Map((await Promise.all(itemQueries)).flat().map(i => [i.id, i])).values()]
  const groupIds = [...new Set([...items.map(i => i.claim_group_id), ...certificates.map(c => c.claim_group_id)].filter(Boolean))]
  const [groups, provenance] = await Promise.all([
    groupIds.length ? read('claim_groups', db.from('claim_groups').select('id,buyer_name,created_at').in('id', groupIds)) : Promise.resolve([]),
    artworkIds.length ? read('provenance', db.from('artwork_provenance_public').select('id,artwork_id,event_type,event_date,title,description,created_at').in('artwork_id', artworkIds).order('created_at', { ascending: true })) : Promise.resolve([]),
  ])
  return { artworks, physicalUnits, orders, favorites: favorites.filter(f => f.artworks), certificates: [...certificates, ...physicalCertificates.map(c => ({ ...c, claim_group_id: null, physical_edition: true }))].sort((a,b)=>new Date(b.issued_at)-new Date(a.issued_at)),
    pendingClaims: artworks.filter(a => a.pending_owner_id === uid),
    groups: groups.map(g => ({ ...g, items: items.filter(i => i.claim_group_id === g.id) })), provenance, warnings }
}
