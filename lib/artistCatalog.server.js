import {HttpError} from './certificates/adminAuth.server.js'
import {ownArtwork,ownProduct,workspaceRead} from './artistWorkspace.server.js'
import {catalogService} from './productCatalog/service.js'

// No global price-book, order, fulfillment, approval, publication or supplier-sync privileges.
export const artistCatalogOperations=new Set(['list','artworkSearch','artworkAssets','listSessions','resumeSession','createSession',
  'nativeDiscover','nativeDefinition','nativeMatrixSnapshot','nativeMatrixPage','nativeConfigure','nativeResolve','studioVariantCost',
  'reviewStudioSelections','studioDiscover','studioVariants','pinStudioVariants','addNativeCandidate','removeStudioSelection','quoteCandidate','wallArtCosts','saveWallArtDrafts'])
export async function artistCatalogCall(db,actor,operation,input,{makeCatalog=catalogService}={}) {
  if(!artistCatalogOperations.has(operation))throw new HttpError(403,'artist_operation_forbidden')
  if(operation==='list') {
    const offset=input.offset || 0
    const [products,families,books]=await Promise.all([
      workspaceRead(db.from('products').select('id,sku,title_es,title_en,status,legacy_source,family_code').eq('artist_profile_id',actor).order('created_at',{ascending:false}).order('id').range(offset,offset+24)),
      workspaceRead(db.from('product_families').select('code,label_es,label_en').order('code')),
      workspaceRead(db.from('price_books').select('id,code,country,currency,status,name').in('status',['active','draft']).order('code')),
    ])
    return {products,families,books,nextOffset:products.length===25 ? offset+25 : null}
  }
  if(operation==='artworkSearch') {
    const term=input.query.replace(/[%_\\]/g,'').trim()
    if(!term)return []
    const rows=await Promise.all(['title','title_en','sku'].map(column=>workspaceRead(db.from('artworks')
      .select('id,title,title_en,sku,primary_image_url').eq('artist_profile_id',actor).ilike(column,'%'+term+'%').order('title').limit(25))))
    return [...new Map(rows.flat().map(row=>[row.id,row])).values()].slice(0,25)
  }
  if(operation==='listSessions') {
    const offset=input.offset || 0
    const sessions=await workspaceRead(db.from('product_discovery_sessions').select('*,artworks(title,sku,artist_profile_id),wall_art_studio_saves(product_ids)')
      .eq('created_by',actor).order('created_at',{ascending:false}).order('id').range(offset,offset+24))
    return sessions.filter(row=>row.artworks?.artist_profile_id===actor)
  }
  if(operation==='createSession' && !input.artworkId)throw new HttpError(400,'artist_artwork_required')
  if(input.artworkId)await ownArtwork(db,actor,input.artworkId)
  let session=null
  if(input.sessionId) {
    session=await workspaceRead(db.from('product_discovery_sessions').select('id,created_by,artwork_id').eq('id',input.sessionId).eq('created_by',actor).maybeSingle(),'session_missing')
    await ownArtwork(db,actor,session.artwork_id)
  }
  const candidateIds=[input.candidateId,...(input.candidateIds || []),...(input.products || []).flatMap(p=>p.variants.map(v=>v.candidateId))].filter(Boolean)
  for(const id of new Set(candidateIds)) {
    const candidate=await workspaceRead(db.from('product_discovery_candidates').select('session_id').eq('id',id).maybeSingle(),'candidate_missing')
    if(session && candidate.session_id!==session.id)throw new HttpError(404,'candidate_missing')
    const ownSession=await workspaceRead(db.from('product_discovery_sessions').select('id,artwork_id').eq('id',candidate.session_id).eq('created_by',actor).maybeSingle(),'session_missing')
    await ownArtwork(db,actor,ownSession.artwork_id)
  }
  const printIds=[input.artworkPrintId,...(input.rows || []).map(r=>r.artworkPrintId),...(input.products || []).flatMap(p=>p.variants.map(v=>v.artworkPrintId))].filter(Boolean)
  for(const id of new Set(printIds)) {
    const print=await workspaceRead(db.from('artwork_prints').select('artwork_id').eq('id',id).maybeSingle(),'print_missing')
    if(session && print.artwork_id!==session.artwork_id)throw new HttpError(404,'print_missing')
    await ownArtwork(db,actor,print.artwork_id)
  }
  if(input.sourceAssetId) {
    const asset=await workspaceRead(db.from('art_assets').select('artwork_id').eq('id',input.sourceAssetId).maybeSingle(),'asset_missing')
    if(asset.artwork_id!==input.artworkId)throw new HttpError(404,'asset_missing')
    await ownArtwork(db,actor,asset.artwork_id)
  }
  // Only the artist route redirects this one RPC to an atomic ownership wrapper.
  const scoped=operation==='saveWallArtDrafts' ? new Proxy(db,{get(target,key){
    if(key==='rpc')return(name,args)=>target.rpc(name==='save_wall_art_studio' ? 'artist_save_wall_art_studio' : name,args)
    const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value
  }}) : db
  const result=await makeCatalog(scoped,actor)[operation](operation==='nativeDiscover' ? {...input,refresh:false} : operation==='reviewStudioSelections' ? {...input,owner:actor} : input)
  if(operation==='saveWallArtDrafts')for(const id of result)await ownProduct(db,actor,id)
  return result
}