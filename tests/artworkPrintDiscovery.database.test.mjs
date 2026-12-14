import {before,after,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PRINT_SIZE_CATALOG} from '../lib/artworkPrintSizes.js'
import {PGlite} from '@electric-sql/pglite'
const art='10000000-0000-4000-8000-000000000001'
const print='10000000-0000-4000-8000-000000000002'
const actor='10000000-0000-4000-8000-000000000003'
const migrations = [
  '20261208_independent_product_catalog.sql',
  '20261209_product_catalog_legacy_reference.sql',
  '20261210_product_provider_workflows.sql',
  '20261211_product_fulfillment_preparation.sql',
  '20261212_wall_art_studio.sql',
  '20261213_fine_art_commerce.sql',
  '20261214_unified_product_studio.sql',
  '20261215_persistent_supplier_catalog.sql',
  '20261217_provider_native_metadata.sql',
  '20261218_product_studio_matrix_handoff.sql',
  '20261219_studio_print_publication.sql',
  '20261220_studio_print_border.sql',
  '20261221_studio_print_asset_reuse.sql',
  '20261222_studio_production_readiness.sql',
  '20261224_studio_variant_attributes.sql',
]

const db=new PGlite()
const migration=file=>readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8')
const one=async(sql,params)=>(await db.query(sql,params)).rows[0]
before(async()=>{
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema storage;
    create table storage.objects(bucket_id text,name text);
    create function valid_shipping_countries(text[]) returns boolean language sql immutable
      as $$ select $1 is null or $1 <@ array['MX','US','CA','GB','SE']::text[] $$;
    create table artworks(id uuid primary key,title text,title_en text,sku text,primary_image_url text,physical_edition_type text,
      status text,is_historical_version boolean,version_kind text,version_parent_id uuid references artworks,version_published_at timestamptz,allows_prints boolean,
      print_price_mxn numeric,base_price_mxn numeric,calculated_price_mxn numeric,allowed_shipping_countries text[],shipping_policy_ids uuid[]);
    create table artwork_prints(id uuid primary key,artwork_id uuid references artworks,
      title text,sku text,price numeric,is_active boolean default false,is_available boolean default true,size text,paper_type text,finish text,framing text,edition_type text,allowed_shipping_countries text[]);
    create table site_settings(id boolean primary key,global_shipping_countries text[],default_shipping_policies jsonb);
    insert into site_settings values(true,array['MX','US'],'{"open_print":["10000000-0000-4000-8000-000000000008"]}');
    create table shipping_policies(id uuid primary key,active boolean,method text,postal_codes text[],countries text[]);
    insert into shipping_policies values('10000000-0000-4000-8000-000000000008',true,'INCLUDED','{}','{}');
    create view artworks_discoverable as select * from artworks;
    create table orders(id uuid primary key default gen_random_uuid(),shipping_address jsonb,stripe_session_id text,payment_method text,payment_status text,
      status text,charged_currency text,buyer_name text,buyer_email text,buyer_phone text,stripe_payment_intent_id text,
      total_amount_mxn numeric,paid_at timestamptz,buyer_user_id uuid,charged_amount numeric,fx_usd_per_mxn numeric);
    create table order_items(id uuid primary key default gen_random_uuid(),order_id uuid references orders,print_variant_id uuid references artwork_prints,
      title_snapshot text,unit_price_mxn numeric,quantity integer,artwork_id uuid,sku_snapshot text,
      product_type_snapshot text,print_image_url_snapshot text,print_size_snapshot text,print_finish_snapshot text,claim_token_snapshot text,physical_edition_unit_id uuid);
    create function block_unimplemented_physical_edition_sales() returns trigger language plpgsql
      as $$begin
        if new.artwork_id is null then return new;end if;
        raise exception 'legacy guard fixture';
      end$$;
    create trigger fixture_guard before insert on order_items
       for each row execute function block_unimplemented_physical_edition_sales();
    create table print_order_preparations(item_id uuid,revision_id uuid,state text);
    create table print_asset_generations(revision_id uuid,production_file_path text, artwork_id uuid, print_id uuid,
      size text, is_current boolean, production_status text, layout jsonb, effective_dpi int, generated_at timestamptz default now(), master_approved_at timestamptz, master_source_ref jsonb);
    grant select on artworks,artwork_prints,orders,order_items,print_order_preparations,print_asset_generations to service_role;
    insert into artworks(id,title,sku,status,allows_prints,base_price_mxn,calculated_price_mxn)
      values('${art}','Mar','MAR','AVAILABLE',true,1300,1450);
    insert into artwork_prints(id,artwork_id,title,sku,price,size,paper_type,finish,edition_type)
      values('${print}','${art}','Mar print','MAR-P',400,'A3','Cotton','MATTE','OPEN');
  `)

  for(const file of migrations)await db.exec(await migration(file))
  await db.exec(`
    alter table artworks add column description text,add column description_en text;
    alter table artwork_prints add column currency text,add column title_en text,add column description text,
      add column description_en text,add column max_edition_size int,add column image_url text,add column print_gallery_image_id uuid,add column print_provenance_image_id uuid;
    create table artwork_images(id uuid,artwork_id uuid,image_url text);
    create table provenance_event_images_public(id uuid,artwork_id uuid,image_url text);
    alter table print_asset_generations
      alter column revision_id set default gen_random_uuid(),
      alter column is_current set default true,
      add column request_id uuid,add column source_image_ref jsonb,add column border_mode text,
      add column generated_by uuid,add column preview_image_url text,
      add column master_lease uuid,add column master_lease_until timestamptz,add column master_error text,
      add constraint print_asset_generations_size_check check(size in ('A2','A3'));
    create function save_admin_artwork_print(_print jsonb,_create boolean)
    returns jsonb language plpgsql as $$
    declare row artwork_prints;
    begin
      if _create then
        insert into artwork_prints(id,artwork_id,title,size,is_active) values(
          (_print->>'id')::uuid,(_print->>'artwork_id')::uuid,_print->>'title',_print->>'size',(_print->>'is_active')::boolean);
      end if;
      select * into row from artwork_prints where id=(_print->>'id')::uuid;
      return to_jsonb(row);
    end $$;
    update artworks set primary_image_url='https://project.supabase.co/storage/v1/object/public/artworks/source.jpg';
  `)
  await db.exec(await migration('20261228_artwork_print_discovery_sizes.sql'))
  await db.exec(await migration('20261229_artwork_print_master_attachment.sql'))
  // Historical uploaded-master layouts have paper dimensions but no generation mode.
  await one("insert into print_asset_generations(artwork_id,print_id,size,is_current,production_status,layout,effective_dpi) values($1,$2,'A3',true,'PREVIEW_ONLY',$3,300)",
    [art,print,JSON.stringify({algorithmVersion:2,paperWidthMm:297,paperHeightMm:420})])
  await db.exec("create function fine_art_studio_mockups(uuid[]) returns jsonb language sql as $$select '{}'::jsonb$$;create view fixture_existing_mockup_dependency as select fine_art_studio_mockups('{}'::uuid[]) payload")
  try {await db.exec(await migration('20261230_print_presentations.sql'));await db.exec(await migration('20270101_studio_default_commercial_mockup.sql'));await db.exec(await migration('20270101_studio_default_commercial_mockup.sql'))}
  catch(error){console.error('Presentation migration diagnostics',error.message,error.position,error.internalPosition,error.internalQuery,error.where);throw error}
  await db.exec(await migration('20270111_artwork_print_photo_formats.sql'))
  await db.exec(await migration('20270115_artwork_print_resin_format.sql'))
  await db.exec(await migration('20261205083616_4e9ad03e-83a3-466b-9828-8bda51df89b2.sql'))
})
after(()=>db.close())

test('migration backfills only recognized sizes without changing Artwork Print IDs',async()=>{
  const row=await one('select id,size,size_code from artwork_prints where id=$1',[print])
  assert.deepEqual(row,{id:print,size:'A3',size_code:'A3'})
  assert.equal((await one('select orientation from artwork_prints where id=$1',[print])).orientation,'portrait')
  assert.equal((await one("select normalized_artwork_print_size('50 × 70 cm') code")).code,'50X70CM')
  assert.equal((await one("select normalized_artwork_print_size('custom') code")).code,null)
  const catalog=(await db.query('select code,width_mm,height_mm from artwork_print_sizes')).rows
  assert.deepEqual(Object.fromEntries(catalog.map(row=>[row.code,[Number(row.width_mm),Number(row.height_mm)]])),
    Object.fromEntries(Object.entries(PRINT_SIZE_CATALOG).map(([code,preset])=>[code,preset.mm])))
})

test('photo generation stores drafts with exact sizes and rejects equivalent duplicate presentations',async()=>{
  const toPixels=mm=>Math.round(mm/25.4*150)
  const commit=async({size,orientation,mode='preset',request=crypto.randomUUID(),selected=null,expected=null,unit='percent',border=5})=>{
    const mm=PRINT_SIZE_CATALOG[size].mm
    const [paperWidthMm,paperHeightMm]=orientation==='landscape' ? [...mm].reverse() : mm
    const width=toPixels(paperWidthMm),height=toPixels(paperHeightMm)
    const layout={algorithmVersion:1,size,mode,orientation,width,height,paperWidthMm,paperHeightMm,
      left:1,top:1,artworkWidth:width-2,artworkHeight:height-2,outputDpi:150,minimumEffectiveDpi:0,
      marginsMm:{left:1,top:1,bottom:1,right:1},paperType:'Photo paper',borderSpec:{unit,value:border}}
    const {saved}=await one(`select commit_print_asset_revision($1,$2,$3,$4,$5,'OPEN',$6,$7,$8,
      null,'/private-fixture.webp',$9,'margin',150,null,null,null,null,$10) saved`,[
      art,request,actor,crypto.randomUUID(),size,selected,Boolean(selected),expected,
      JSON.stringify({sha256:'fixture'}),JSON.stringify(layout),
    ])
    return saved
  }
  const resin=await commit({size:'55X85CM',orientation:'portrait'})
  const resinPrint=await one('select size_code,orientation from artwork_prints where id=$1',[resin.print_id])
  assert.deepEqual(resinPrint,{size_code:'55X85CM',orientation:'portrait'})
  const portrait=await commit({size:'40X80CM',orientation:'portrait',mode:'quality',unit:'mm',border:20})
  const landscape=await commit({size:'40X80CM',orientation:'landscape',mode:'quality',unit:'mm',border:20})
  assert.notEqual(portrait.print_id,landscape.print_id)
  const revised=await commit({size:'40X80CM',orientation:'portrait',mode:'quality',unit:'mm',border:20,
    selected:portrait.print_id,expected:portrait.revision_id})
  assert.equal(revised.print_id,portrait.print_id)
  assert.notEqual(revised.revision_id,portrait.revision_id)

  const request=crypto.randomUUID()
  const original=await commit({size:'70X70CM',orientation:'square',request})
  const retry=await commit({size:'70X70CM',orientation:'square',request})
  assert.equal(retry.revision_id,original.revision_id)
  await assert.rejects(commit({size:'70X70CM',orientation:'square',unit:'mm',border:35}),/generation_conflict/)
  assert.deepEqual(await one('select size_code,orientation,is_active from artwork_prints where id=$1',[original.print_id]),
    {size_code:'70X70CM',orientation:'square',is_active:false})
  assert.equal((await one('select count(*)::int total from product_variants where artwork_print_id=$1',[original.print_id])).total,0)
})

test('selection and draft pin a print without a master, then resolve only that print after attachment',async()=>{
  const {id:source}=await one("insert into artwork_prints(id,artwork_id,title,size,size_code,is_active) values(gen_random_uuid(),$1,'Source A2','Portrait paper with border','A2',false) returning id",[art])
  const {id:other}=await one("insert into artwork_prints(id,artwork_id,title,size,is_active) values(gen_random_uuid(),$1,'Other A2','A2',true) returning id",[art])
  const spec={externalVariantId:'a2',title:'A2',widthMm:420,heightMm:594,attributes:{size:'A2',orientation:'portrait'}}
  await one("insert into provider_catalog_products(provider_code,external_id,title) values('gelato','reference-paper','Paper')")
  await one("insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification) values('gelato','reference-paper','a2','a2',$1)",[JSON.stringify(spec)])
  const {id:session}=await one("insert into product_discovery_sessions(artwork_id,created_by,criteria) values($1,$2,$3) returning id",
    [art,actor,JSON.stringify({workflow:'wall_art',providers:['gelato'],countries:['MX'],requireValidatedMasters:true})])
  const {id:candidate}=await one("insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot) values($1,'gelato','reference-paper','a2',$2) returning id",
    [session,JSON.stringify({variant:spec})])
  await one("select set_studio_print_selection($1,$2,$3,'{}',$4)",[actor,session,candidate,source])
  const manifest=(await one('select criteria from product_discovery_sessions where id=$1',[session])).criteria.matrixSelections
  assert.equal(manifest[0].artworkPrintId,source)
  await one("select set_studio_print_selection($1,$2,$3,'{}',$4)",[actor,session,candidate,other])
  await one("select remove_studio_print_selection($1,$2,$3,'{}',$4)",[actor,session,candidate,other])
  assert.equal((await one('select criteria from product_discovery_sessions where id=$1',[session])).criteria.matrixSelections[0].artworkPrintId,source)
  await assert.rejects(one("select set_studio_print_selection($1,$2,$3,'{}',$4)",[crypto.randomUUID(),session,candidate,source]),/wall_art_session_invalid/)
  await assert.rejects(one("select set_studio_print_selection($1,$2,$3,'{}',$4)",[actor,session,candidate,crypto.randomUUID()]),/studio_artwork_print_required/)
  const payload=[{family:'fine_art_print',titleEs:'Pinned draft',variants:[{candidateId:candidate,artworkPrintId:source,
    attributes:{size:'A2',orientation:'portrait'},fit:'contain',borderMm:0,scenes:['gallery'],primaryScene:'gallery',prices:[]}]}]
  await one('update artwork_prints set is_active=false where id=$1',[source])
  const {ids}=await one('select save_wall_art_studio($1,$2,$3) ids',[actor,session,JSON.stringify(payload)])
  const variant=await one('select * from product_variants where product_id=$1',[ids[0]])
  assert.equal(variant.artwork_print_id,source)
  assert.equal(variant.status,'draft')
  assert.equal((await one('select is_active from artwork_prints where id=$1',[source])).is_active,false)
  assert.equal((await db.query('select id from public_fine_art_variant_ids(null,array[$1]::uuid[])',[variant.id])).rows.length,0)
  await assert.rejects(one("update product_variants set artwork_print_id=$2 where id=$1",[variant.id,other]),/print_identity_locked/)
  await assert.rejects(one("update artwork_prints set size_code='A1' where id=$1",[source]),/print_identity_locked/)
  await assert.rejects(one('delete from artwork_prints where id=$1',[source]),/foreign key/)

  const layout={algorithmVersion:2,size:'A2',width:4961,height:7016,sourceWidth:4961,sourceHeight:7016,
    paperWidthMm:420,paperHeightMm:594,effectiveDpi:300,outputDpi:300,fitStrategy:'contain',crop:null,
    marginsMm:{top:0,right:0,bottom:0,left:0}}
  const attach=async(id,expected=null)=>{
    const request=crypto.randomUUID()
    const path='attached/'+art+'/'+id+'/'+request+'/master.jpg'
    return one('select attach_artwork_print_master($1,$2,$3,$4,$5,$6,$7,$8,$9) result',
      [id,expected,'A2',path,request,actor,'a'.repeat(64),JSON.stringify(layout),300])
  }
  await attach(other)
  assert.notEqual((await one('select * from studio_print_master_resolution($1)',[variant.id])).status,'available')
  const attached=(await attach(source)).result
  assert.equal(attached.printId,source)
  const resolution=await one('select * from studio_print_master_resolution($1)',[variant.id])
  assert.equal(resolution.status,'available')
  assert.equal(resolution.revision_id,attached.revisionId)
  await one('select link_studio_print_master($1)',[variant.id])
  assert.ok((await one('select production_asset_id from provider_product_mappings where product_variant_id=$1',[variant.id])).production_asset_id)
  assert.equal((await one('select artwork_print_id from product_variants where id=$1',[variant.id])).artwork_print_id,source)
  assert.equal(Number((await one('select count(*) n from orders')).n),0)
})

test('attaching to a pending preview preserves its revision ID and rejects stale requests',async()=>{
  const {id}=await one("insert into artwork_prints(id,artwork_id,title,size,is_active) values(gen_random_uuid(),$1,'Pending','A3',true) returning id",[art])
  const {revision_id}=await one("insert into print_asset_generations(artwork_id,print_id,size,is_current,production_status,layout) values($1,$2,'A3',true,'PREVIEW_ONLY',$3) returning revision_id",
    [art,id,JSON.stringify({effectiveDpi:240,paperWidthMm:297,paperHeightMm:420})])
  const request=crypto.randomUUID()
  const args=[id,crypto.randomUUID(),'A3','attached/'+art+'/'+id+'/'+request+'/master.jpg',request,actor,'b'.repeat(64),
    JSON.stringify({algorithmVersion:2,size:'A3'}),300]
  await assert.rejects(one('select attach_artwork_print_master($1,$2,$3,$4,$5,$6,$7,$8,$9)',args),/layout_changed/)
  args[1]=revision_id
  const {result}=await one('select attach_artwork_print_master($1,$2,$3,$4,$5,$6,$7,$8,$9) result',args)
  assert.equal(result.revisionId,revision_id)
  assert.equal(Number((await one('select count(*) n from print_asset_generations where print_id=$1',[id])).n),1)
  assert.equal((await one('select production_status from print_asset_generations where revision_id=$1',[revision_id])).production_status,'MASTER_READY')
})


test('two borders of one supplier configuration save separate drafts and per-print mockups',async()=>{
  const ids=[]
  for(const edge of [5,10]) {
    const {id}=await one("insert into artwork_prints(id,artwork_id,title,size,is_active,orientation,border_unit,border_value,image_url,preview_is_prepared) values(gen_random_uuid(),$1,'Border','A2',true,'portrait','percent',$2,$3,true) returning id",[art,edge,'https://project.supabase.co/storage/v1/object/public/artworks/preview-'+edge+'.webp'])
    ids.push(id)
  }
  const spec={widthMm:420,heightMm:594,attributes:{size:'A2',orientation:'portrait'}}
  const {id:session}=await one('insert into product_discovery_sessions(artwork_id,created_by,criteria) values($1,$2,$3) returning id',[art,actor,JSON.stringify({workflow:'wall_art',providers:['gelato']})])
  const {id:candidate}=await one("insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot) values($1,'gelato','reference-paper','a2',$2) returning id",[session,JSON.stringify({variant:spec})])
  for(const id of ids)await one("select set_studio_print_selection($1,$2,$3,'{}',$4)",[actor,session,candidate,id])
  assert.equal((await one('select criteria from product_discovery_sessions where id=$1',[session])).criteria.matrixSelections.length,2)
  const payload=[{family:'fine_art_print',titleEs:'Borders',variants:ids.map(artworkPrintId=>({candidateId:candidate,artworkPrintId,configuration:{},attributes:{size:'A2',orientation:'portrait'},fit:'contain',borderMm:0,scenes:['gallery'],primaryScene:'gallery',prices:[]}))}]
  const saved=await one('select save_wall_art_studio($1,$2,$3) ids',[actor,session,JSON.stringify(payload)])
  const rows=(await db.query('select v.artwork_print_id,w.source_url,w.border_mm from product_variants v join wall_art_mockups w on w.variant_id=v.id where v.product_id=$1',[saved.ids[0]])).rows
  assert.deepEqual(new Set(rows.map(row=>row.artwork_print_id)),new Set(ids))
  assert.equal(new Set(rows.map(row=>row.source_url)).size,2)
  assert.ok(rows.every(row=>Number(row.border_mm)===0))
  assert.equal(Number((await one('select count(*) n from product_discovery_selections where candidate_id=$1',[candidate])).n),2)
})

test('preview-only prepared upload completes on the same print and revision',async()=>{
  const {id}=await one("insert into artwork_prints(id,artwork_id,title,size,is_active,orientation,border_unit,border_value) values(gen_random_uuid(),$1,'Prepared','A3',true,'portrait','percent',5) returning id",[art])
  const layout={algorithmVersion:3,size:'A3',orientation:'portrait',paperWidthMm:297,paperHeightMm:420,outputDpi:300,effectiveDpi:null,borderSpec:{unit:'percent',value:5}}
  const preview='https://project.supabase.co/storage/v1/object/public/artworks/prepared.webp'
  const first=(await one('select commit_prepared_print_files($1,null,$2,$3,$4,null,$5,$6,true,720,1018) result',[id,crypto.randomUUID(),actor,preview,JSON.stringify(layout),JSON.stringify({sha256:'a'.repeat(64)})])).result
  const uploadId=crypto.randomUUID(),source={sha256:'b'.repeat(64),uploadId,effectiveDpi:300}
  layout.effectiveDpi=300
  const path='attached/'+art+'/'+id+'/'+uploadId+'/master'
  const second=(await one('select commit_prepared_print_files($1,$2,$3,$4,$5,$6,$7,$8,false,720,1018) result',[id,first.revisionId,uploadId,actor,preview,path,JSON.stringify(layout),JSON.stringify(source)])).result
  assert.equal(second.revisionId,first.revisionId)
  assert.equal(second.printId,id)
  assert.equal((await one('select production_file_path from print_asset_generations where revision_id=$1',[first.revisionId])).production_file_path,path)
  assert.equal(Number((await one('select count(*) n from orders')).n),0)
})


test('existing Studio drafts resolve their exact border mockup by default without clearing other publication checks',async()=>{
 const rows=(await db.query("select v.id,w.source_url from product_variants v join products p on p.id=v.product_id join wall_art_mockups w on w.variant_id=v.id where p.title_es='Borders' order by w.source_url")).rows
 assert.equal(rows.length,2)
 const sources=(await db.query('select * from fine_art_studio_default_mockups($1)',['{'+rows.map(row=>row.id).join(',')+'}'])).rows
 assert.deepEqual(new Set(sources.map(row=>row.source_url)),new Set(rows.map(row=>row.source_url)))
 for(const row of rows){
  const old=(await one('select fine_art_variant_problems_without_studio_default($1) problems',[row.id])).problems
  const current=(await one('select fine_art_variant_problems($1) problems',[row.id])).problems
  assert.ok(old.includes('image'))
  assert.deepEqual(current,old.filter(code=>code!=='image'))
 }
 const row=rows[0]
 await one("update wall_art_mockups set source_url='https://project.supabase.co/storage/v1/object/public/artworks/unrelated.webp' where variant_id=$1",[row.id])
 assert.equal((await db.query('select * from fine_art_studio_default_mockups($1)',['{'+row.id+'}'])).rows.length,0)
 assert.ok((await one('select fine_art_variant_problems($1) problems',[row.id])).problems.includes('image'))
 await one('update wall_art_mockups set source_url=$2 where variant_id=$1',[row.id,row.source_url])
 await db.exec('set role anon')
 await assert.rejects(db.query('select * from fine_art_studio_default_mockups($1)',['{'+row.id+'}']),/permission denied/)
 await db.exec('reset role')
})

test('default mockup migration preserves an existing incompatible function and its dependencies',async()=>{
 assert.deepEqual((await one('select payload from fixture_existing_mockup_dependency')).payload,{})
 assert.equal((await one("select pg_get_function_result('fine_art_studio_mockups(uuid[])'::regprocedure) result")).result,'jsonb')
})

test('Studio publication needs commercial approval but defers master and production mapping',async()=>{
  await db.exec(await migration('20270102_studio_commercial_publication.sql'))
  await db.exec(await migration('20270102_studio_commercial_publication.sql'))
  const v=await one("select v.* from product_variants v join products p on p.id=v.product_id where p.title_es='Borders' order by v.id limit 1")
  await one("update products set title_en='Borders',description_es='Bordes',description_en='Borders' where id=$1",[v.product_id])
  await one("update product_variants set allowed_countries=array['MX'] where id=$1",[v.id])
  await one(`update product_discovery_sessions set criteria=criteria || '{"countries":["MX"]}'::jsonb where id in
    (select c.session_id from product_discovery_candidates c join product_discovery_selections s on s.candidate_id=c.id where s.product_variant_id=$1)`,[v.id])
  const problems=async()=>(await one('select fine_art_variant_problems($1) codes',[v.id])).codes
  assert.deepEqual(await problems(),['price_mx'])
  const {id:book}=await one("select id from price_books where code='mx-mxn'")
  const {id:entry}=await one('insert into price_book_entries(price_book_id,product_variant_id,amount_minor) values($1,$2,10000) returning id',[book,v.id])
  await one('select approve_catalog_price($1,$2)',[actor,entry])
  await one('select activate_catalog_price_book($1,$2)',[actor,book])
  assert.deepEqual(await problems(),[])
  const mapping=await one('select * from provider_product_mappings where product_variant_id=$1',[v.id])
  assert.equal(mapping.production_asset_id,null)
  assert.equal(mapping.enabled,false)
  for(const change of ["update fulfillment_providers set enabled=false where code='gelato'",
    "update provider_product_mappings set validation_status='rejected' where product_variant_id='"+v.id+"'",
    "update product_variants set allowed_countries=array['US'] where id='"+v.id+"'"]){
    await db.exec('begin');await db.exec(change)
    assert.ok((await problems()).includes('provider_mapping'))
    await db.exec('rollback')
  }
  await one('select review_catalog_product($1,$2)',[actor,v.product_id])
  await one("select transition_fine_art_product($1,$2,'approve')",[actor,v.product_id])
  await one("select transition_fine_art_product($1,$2,'publish',$3)",[actor,v.product_id,v.id])
  assert.equal((await one('select id from public_fine_art_variant_ids(null,array[$1]::uuid[])',[v.id])).id,v.id)
  assert.equal((await one('select artwork_print_id from product_variants where id=$1',[v.id])).artwork_print_id,v.artwork_print_id)
  await assert.rejects(one('select enable_catalog_provider_mapping($1,$2,null,array[\'MX\'])',[actor,mapping.id]),/fulfillment_not_eligible/)
  await assert.rejects(one('select prepare_catalog_fulfillment($1,$2,$3)',[actor,crypto.randomUUID(),mapping.id]),/fulfillment_not_eligible/)
  assert.equal((await one('select enabled from provider_product_mappings where id=$1',[mapping.id])).enabled,false)
  // The master can be attached after publication, without recreating the print or
  // silently enabling its supplier mapping.
  const layout={algorithmVersion:2,size:'A2',width:4961,height:7016,paperWidthMm:420,paperHeightMm:594,effectiveDpi:300,outputDpi:300,fitStrategy:'contain'}
  await one(`insert into print_asset_generations(artwork_id,print_id,size,is_current,production_status,production_file_path,layout,effective_dpi,master_approved_at)
    values($1,$2,'A2',true,'MASTER_READY','late-master.jpg',$3,300,now())`,[art,v.artwork_print_id,JSON.stringify(layout)])
  await one('select link_studio_print_master($1)',[v.id])
  const linked=await one('select * from provider_product_mappings where id=$1',[mapping.id])
  assert.ok(linked.production_asset_id)
  assert.equal(linked.enabled,false)
  assert.equal((await one('select artwork_print_id from product_variants where id=$1',[v.id])).artwork_print_id,v.artwork_print_id)
  assert.equal(Number((await one('select count(*) n from orders')).n),0)
})

test('a Studio batch saves 36 under one product and publishes 34 before retrying the two failures',async()=>{
  await db.exec(await migration('20270103_studio_bulk_variants.sql'))
  const artworkPrint=(await one("select id from artwork_prints where artwork_id=$1 and size_code='A2' and is_active limit 1",[art])).id
  const {id:session}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[art,actor])
  const {id:book}=await one("select id from price_books where code='mx-mxn'")
  const variants=[]
  for(let index=0;index<36;index++){
    const sku='bulk-a2-'+index
    const spec=JSON.stringify({widthMm:420,heightMm:594,attributes:{size:'A2',orientation:'portrait'}})
    await one(`insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification)
      values('gelato','reference-paper',$1,$1,$2)`,[sku,spec])
    const {id:candidateId}=await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
      values($1,'gelato','reference-paper',$2,jsonb_build_object('variant',$3::jsonb)) returning id`,[session,sku,spec])
    await one("select set_studio_print_selection($1,$2,$3,'{}',$4)",[actor,session,candidateId,artworkPrint])
    variants.push({candidateId,artworkPrintId:artworkPrint,configuration:{},attributes:{size:'A2',orientation:'portrait'},
      fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:index<34 ? [{bookId:book,amountMinor:10000}] : []})
  }
  const payload=JSON.stringify([{family:'fine_art_print',titleEs:'Lote',titleEn:'Batch',
    descriptionEs:'Lote de variantes',descriptionEn:'Variant batch',variants}])
  const args=[actor,session,payload]
  const {ids}=await one('select save_wall_art_studio($1,$2,$3) ids',args)
  assert.equal(ids.length,1)
  assert.deepEqual((await one('select save_wall_art_studio($1,$2,$3) ids',args)).ids,ids)
  const rows=(await db.query('select id from product_variants where product_id=$1 order by id',ids)).rows.map(row=>row.id)
  assert.equal(rows.length,36)
  const publish=async selected=>(await one('select publish_studio_variants($1,$2,$3::uuid[]) result',[actor,ids[0],selected])).result
  const results=[]
  for(let offset=0;offset<rows.length;offset+=12)results.push(...await publish(rows.slice(offset,offset+12)))
  assert.equal(results.filter(row=>row.published).length,34)
  const failed=results.filter(row=>!row.published)
  assert.equal(failed.length,2)
  for(const row of failed) {
    assert.deepEqual(row.problems,['price_mx'])
    assert.equal((await one('select status from product_variants where id=$1',[row.variantId])).status,'draft')
    await one('insert into price_book_entries(price_book_id,product_variant_id,amount_minor) values($1,$2,10000)',[book,row.variantId])
  }
  assert.ok((await publish(failed.map(row=>row.variantId))).every(row=>row.published))
  assert.ok((await publish(rows.slice(0,12))).every(row=>row.published))
  assert.equal((await one("select count(*)::int n from product_variants where product_id=$1 and status='active'",ids)).n,36)
})

test('enable an additional Gelato market with an exact quote and preserve Mexico',async()=>{
  await db.exec(await migration('20270106_studio_gelato_markets.sql'))
  await db.exec(await migration('20270130_studio_missing_market_prices.sql'))
  const variant=await one(`select v.id,v.product_id,m.id as mapping_id,m.external_variant_id,s.candidate_id
    from product_variants v join products p on p.id=v.product_id
    join provider_product_mappings m on m.product_variant_id=v.id
    join product_discovery_selections s on s.product_variant_id=v.id
    where p.title_es='Lote' and v.status='active' order by v.id limit 1`)
  const neighbor=await one('select id from product_variants where product_id=$1 and id<>$2 limit 1',[variant.product_id,variant.id])
  const {id:us}=await one("select id from price_books where code='us-usd'")
  const mx=()=>one(`select e.id,e.amount_minor,e.status from price_book_entries e join price_books b on b.id=e.price_book_id
    where e.product_variant_id=$1 and b.code='mx-mxn'`,[variant.id])
  const initial=await mx()
  const options={kind:'studio_market',variantId:variant.id,mappingId:variant.mapping_id,uid:variant.external_variant_id}
  const createQuote=async(expires,metadata=options)=>(await one(`insert into provider_quotes
    (candidate_id,country,currency,manufacturing_minor,shipping_minor,expires_at,options,created_by,quoted_at)
    values($1,'US','USD',2000,500,$2,$3,$4,least(now(),$2::timestamptz-interval '1 minute')) returning id`,[variant.candidate_id,expires,JSON.stringify(metadata),actor])).id
  const valid=await createQuote(new Date(Date.now()+60000).toISOString())
  const expired=await createQuote(new Date(Date.now()-60000).toISOString())
  const save=(quote,target=variant.id,amount=4500)=>one('select enable_studio_gelato_market($1,$2,$3,$4,$5,$6) id',
    [actor,variant.product_id,target,us,quote,amount])
  await assert.rejects(save(expired),/market_quote_invalid_or_expired/)
  await assert.rejects(save(valid,neighbor.id),/market_quote_invalid_or_expired/)
  // The deployed view does not expose shipping fields. Reproduce the previous failure.
  await db.exec('alter view artworks_discoverable rename column allowed_shipping_countries to hidden_countries')
  await db.exec('alter view artworks_discoverable rename column shipping_policy_ids to hidden_policies')
  await assert.rejects(save(valid),error=>error.code==='42703')
  await db.exec(await migration('20270131_studio_market_shipping_source.sql'))
  await db.exec('begin')
  try {
    await db.query("update artworks set allowed_shipping_countries=array['MX'] where id=$1",[art])
    await assert.rejects(save(valid),/market_shipping_not_configured/)
  } finally {await db.exec('rollback')}
  assert.deepEqual((await one('select allowed_countries from product_variants where id=$1',[variant.id])).allowed_countries,['MX'])
  const {id:entry}=await save(valid)
  assert.equal((await save(valid)).id,entry)
  await assert.rejects(save(valid,variant.id,9900),/market_already_enabled/)
  const sale=await one(`select e.amount_minor,e.status,e.provider_quote_id,b.status as book_status,b.country
    from price_book_entries e join price_books b on b.id=e.price_book_id where e.id=$1`,[entry])
  assert.deepEqual({...sale,amount_minor:Number(sale.amount_minor)},
    {amount_minor:4500,status:'active',provider_quote_id:valid,book_status:'active',country:'US'})
  assert.deepEqual(await mx(),initial)
  const persisted=await one('select allowed_countries from product_variants where id=$1',[variant.id])
  assert.deepEqual(persisted.allowed_countries,['MX','US'])
  const entries=(await db.query('select * from price_book_entries where product_variant_id=$1',[variant.id])).rows
  const priceBooks=(await db.query("select * from price_books where code in ('mx-mxn','us-usd')")).rows
  const {marketVariant}=await import('../lib/productCatalog/commerce.js')
  const offer={id:variant.id,countries:persisted.allowed_countries,entries,priceBooks}
  assert.equal(marketVariant(offer,'US','USD').entryId,entry)
  assert.equal(marketVariant(offer,'US','USD').amountMinor,4500)
  assert.equal(marketVariant(offer,'MX','MXN').entryId,initial.id)
  assert.deepEqual((await one('select allowed_countries from product_variants where id=$1',[neighbor.id])).allowed_countries,['MX'])
  await one("update provider_quotes set quoted_at=now()-interval '2 seconds', expires_at=now()-interval '1 second' where id=$1",[valid])
  assert.deepEqual((await one('select fine_art_variant_problems($1) problems',[variant.id])).problems,[])
  assert.equal((await one('select id from public_fine_art_variant_ids(null,array[$1]::uuid[])',[variant.id])).id,variant.id)
  assert.equal((await one('select enabled from provider_product_mappings where id=$1',[variant.mapping_id])).enabled,false)
  assert.equal((await one('select count(*)::int n from price_book_entries where product_variant_id=$1 and price_book_id=$2',[variant.id,us])).n,1)
  await db.exec('set role authenticated')
  try { await assert.rejects(save(valid),/permission denied/) }
  finally { await db.exec('reset role') }
})

test('recover Gelato drafts in the original market without duplicating variants or approving publication',async()=>{
  await db.exec('begin')
  try {
    const {id:product}=await one("select id from products where title_es='Lote'")
    const {id:book}=await one("select id from price_books where code='mx-mxn'")
    const ids=(await db.query('select id from product_variants where product_id=$1 order by id limit 3',[product])).rows.map(row=>row.id)
    await one("update products set status='draft' where id=$1 returning id",[product])
    await db.query("update product_variants set status='draft',allowed_countries=array['MX'] where id=any($1::uuid[])",[ids])
    await db.query("update product_variants set allowed_countries=null where id=$1",[ids[0]])
    await db.query("delete from price_book_entries where product_variant_id=any($1::uuid[])",[ids])
    const targets=(await db.query('select * from studio_gelato_market_targets($1,$2)',[product,ids])).rows
    assert.equal(targets.length,3)
    for(const target of targets){
      const id=target.variant_id
      const options={kind:'studio_market',variantId:id,mappingId:target.mapping_id,uid:target.uid}
      const {id:quote}=await one(`insert into provider_quotes
        (candidate_id,country,currency,manufacturing_minor,shipping_minor,expires_at,options,created_by)
        values($1,'MX','MXN',2000,500,now()+interval '10 minutes',$2,$3) returning id`,[target.candidate_id,JSON.stringify(options),actor])
      const save=()=>one('select enable_studio_gelato_market($1,$2,$3,$4,$5,4500) id',[actor,product,id,book,quote])
      assert.deepEqual(await save(),await save())
      assert.deepEqual(await one('select status,allowed_countries from product_variants where id=$1',[id]),{status:'draft',allowed_countries:['MX']})
    }
    const {id:other}=await one("select id from price_books where code='us-usd'")
    const {id:draft}=await one('insert into price_book_entries(price_book_id,product_variant_id,amount_minor) values($1,$2,5000) returning id',[other,ids[0]])
    const publish=bookId=>one('select publish_priced_studio_variants($1,$2,$3,$4) result',[actor,product,ids,bookId])
    assert.ok((await publish(other)).result.every(row=>!row.published))
    const {result}=await publish(book)
    assert.equal((await one('select status from price_book_entries where id=$1',[draft])).status,'draft')
    assert.ok(result.every(row=>row.published),JSON.stringify(result))
  } finally {await db.exec('rollback')}
})
