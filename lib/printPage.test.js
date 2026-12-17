import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {printArguments, printParams, printWindow, readPrintStage} from './printRead.js'
import {appendPage,collectionQuery} from './printPage.js'

test('market and filters reset the list and stale or duplicate pages cannot mix',()=>{
  const params=new URLSearchParams('page=8&framing=unframed&frameColor=black&sort=title')
  const key=collectionQuery(params,'MX','MXN','es')
  assert.deepEqual(JSON.parse(key).filters,{framing:'unframed',sort:'title',lang:'es'})
  params.set('type','metal')
  params.set('sort','recent')
  assert.deepEqual(JSON.parse(collectionQuery(params,'MX','MXN','es')).filters,
    {type:'metal',framing:'unframed',sort:'recent'})
  const current={key,next:24,records:[{artworkSku:'a'}]}
  const next={key,offset:24,next:null,records:[{artworkSku:'a'},{artworkSku:'b'}]}
  assert.equal(appendPage(current,{...next,key:collectionQuery(params,'US','USD','en')}),current)
  assert.equal(appendPage(current,{...next,offset:48}),current)
  assert.deepEqual(appendPage(current,next).records,next.records)
})

test('quick categories preserve the search and sort before pagination',()=>{
  for(const type of ['poster','canvas','fineArt','acrylic']){
    const params=new URLSearchParams({type,q:'tinta',sort:'price'})
    assert.deepEqual(JSON.parse(collectionQuery(params,'MX','MXN','es')).filters,{type,q:'tinta',sort:'price'})
  }
})

test('database pages by artwork after filtering and ranking all active variants',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`
      create role service_role; create role anon; create role authenticated;
      create table artworks(id uuid,title text,title_en text,series text,allowed_shipping_countries text[]);
      create table products(id uuid,title_es text,title_en text,family_code text);
      create table product_variants(id uuid,product_id uuid,allowed_countries text[],artwork_print_id uuid);
      create table artwork_products(product_id uuid,artwork_id uuid,is_primary boolean);
      create table artwork_prints(id uuid,artwork_id uuid,is_active boolean,border_unit text,border_value numeric);
      create table wall_art_mockups(variant_id uuid,width_mm numeric,height_mm numeric,border_mm numeric);
      create table product_variant_attribute_values(variant_id uuid,attribute_code text,text_value text,enum_value text,number_value numeric,boolean_value boolean);
      create table product_variant_assets(variant_id uuid,asset_id uuid,role text,is_primary boolean,verified_at timestamptz);
      create table art_assets(id uuid,visibility text,processing_status text,asset_type text,public_url text);
      create table price_books(id int,status text,country text,currency text,priority int,channel text,segment text,valid_from timestamptz,valid_to timestamptz);
      create table price_book_entries(product_variant_id uuid,price_book_id int,amount_minor int,status text,valid_from timestamptz,valid_to timestamptz);
      create function public_listed_fine_art_variant_ids(uuid[],uuid[]) returns table(id uuid) language sql as $$select id from product_variants$$;
      create function fine_art_studio_default_mockups(uuid[]) returns table(variant_id uuid) language sql as $$select unnest($1)$$;
      insert into artworks select md5(i::text)::uuid,'Title '||i,null,'S',null from generate_series(1,54) i;
      insert into products select id,'Print','Print','canvas' from artworks;
      insert into artwork_products select id,id,true from artworks;
      insert into artwork_prints select id,id,title<>'Title 54','percent',10 from artworks;
      insert into product_variants select md5(id::text||j)::uuid,id,null,id from artworks cross join generate_series(1,2) j;
      insert into price_books values(1,'active','MX','MXN',1,'storefront',null,null,null);
      insert into price_book_entries select id,1,100+row_number() over(), 'active',null,null from product_variants;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20270203_print_collection_page.sql',import.meta.url),'utf8'))
    const page=async(offset,filters={},country='MX')=>(await db.query(
      "select print_collection_page(array['MX','US'],$1,'MXN',$2,$3) result",[country,JSON.stringify(filters),offset])).rows[0].result
    const pages=await Promise.all([0,24,48].map(n=>page(n,{sort:'price'})))
    assert.deepEqual(pages.map(p=>p.items.length),[24,24,5])
    const items=pages.flatMap(p=>p.items)
    assert.equal(new Set(items.map(x=>x.id)).size,53)
    assert.ok(items.every((x,i)=>x.multiple && (!i || x.amount>items[i-1].amount)))
    assert.equal((await page(0,{q:'title 53',border:'percent:10'})).total,1)
    assert.equal((await page(0,{},'US')).total,0)
    await db.exec(`
      alter table artworks add column version_parent_id uuid,add column series_id uuid;
      create view artworks_discoverable as select * from artworks;
      create table series(id uuid,title text);
      create table provider_product_mappings(product_variant_id uuid,provider_code text,external_variant_id text);
      insert into wall_art_mockups select id,300,400,0 from product_variants;
      insert into product_variant_attribute_values(variant_id,attribute_code,text_value)
        select id,'frame_color','black' from product_variants;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20270204_wall_collection_page.sql',import.meta.url),'utf8'))
    const wall=async(offset,filters)=>(await db.query(
      "select wall_collection_page(array['MX'],'MX','MXN',$1,$2,md5('1')::uuid) result",
      [JSON.stringify(filters),offset])).rows[0].result
    const filters={orientation:'portrait',border:'percent:10',frame:['black','',null,null]}
    const results=await Promise.all([0,24,48].map(start=>wall(start,filters)))
    assert.deepEqual(results.map(r=>r.ids.length),[24,24,4])
    assert.equal(new Set(results.flatMap(r=>r.ids)).size,52)
    assert.equal((await wall(0,{...filters,orientation:'landscape'})).total,0)
    await db.exec(`
      alter table product_variants add column created_at timestamptz default '2026-01-01';
      create table product_discovery_selections(product_variant_id uuid,candidate_id uuid);
      create table product_discovery_candidates(id uuid,provider_code text,external_variant_id text,catalog_snapshot jsonb);
      update artworks set series=case when title='Title 1' then 'Alpha' else 'Zulu' end;
      update product_variants set created_at='2026-12-01' where product_id=md5('2')::uuid;
      insert into product_variant_attribute_values(variant_id,attribute_code,text_value)
        select id,'commercial_family',case when product_id=md5('2')::uuid then 'metal' else 'framed_canvas' end
        from product_variants where id=md5(product_id::text||'1')::uuid;
      insert into provider_product_mappings select id,'gelato','framed_fine_arts_poster_sample'
        from product_variants where id=md5(product_id::text||'2')::uuid;
      insert into product_discovery_selections select product_variant_id,product_variant_id from provider_product_mappings;
      insert into product_discovery_candidates select product_variant_id,provider_code,external_variant_id,
        '{"catalogId":"fine-art-framed-poster"}' from provider_product_mappings;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20270206_print_type_order.sql',import.meta.url),'utf8'))
    await db.exec(`
      alter table artworks add column medium text,add column medium_en text;
      update artworks set medium='Tinta china', medium_en='India ink' where title='Title 1';
      insert into series values (md5('archive')::uuid,'Archive series');
      update artworks set series_id=md5('archive')::uuid where title='Title 1';
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20270207_print_search_medium_series.sql',import.meta.url),'utf8'))
    for(const q of ['tinta CHINA','india ink','archive series','Alpha'])assert.equal((await page(0,{q})).total,1)
    assert.equal((await page(0,{q:'Zulu'})).total,52)
    const artworkFor=async id=>(await db.query('select title from artworks a join product_variants v on v.product_id=a.id where v.id=$1',[id])).rows[0].title
    const first=await page(0)
    assert.equal(await artworkFor(first.items[0].id),'Title 1')
    assert.equal(await artworkFor((await page(0,{sort:'recent'})).items[0].id),'Title 2')
    const metal=await page(0,{type:'metal'})
    assert.deepEqual(metal.facets.type,['canvas','fineArt','metal'])
    assert.equal(metal.total,1)
    assert.equal(metal.items[0].multiple,false)
    assert.equal((await page(0,{type:'fineArt'})).total,53)
    assert.equal((await page(0,{type:'acrylic'})).total,0)
    const canvas=await Promise.all([0,24,48].map(offset=>page(offset,{type:'canvas'})))
    assert.equal(new Set(canvas.flatMap(p=>p.items.map(i=>i.id))).size,52)
    await db.exec(`
      alter table products add column legacy_source text;
      alter table artworks add column primary_image_url text;
      alter table wall_art_mockups add column source_url text, add column fit text,
        add column primary_scene text, add column scenes text[];
      alter table product_discovery_selections add column configuration jsonb;
      alter table product_discovery_candidates add column session_id uuid, add column external_id text;
      alter table provider_product_mappings add column external_configuration jsonb, add column external_id text;
      create table product_discovery_sessions(id uuid,artwork_id uuid,criteria jsonb);
      create table artwork_images(artwork_id uuid,image_url text);
      create table provenance_event_images_public(artwork_id uuid,image_url text);
      alter table product_variants add primary key(id);
      drop function fine_art_studio_default_mockups(uuid[]);
      create function fine_art_studio_default_mockups(_variants uuid[]) returns table(variant_id uuid,source_url text)
        language sql as $$select unnest(_variants),null::text$$;
      drop table artwork_prints;
      alter table product_variants drop column artwork_print_id;
      update wall_art_mockups set source_url='https://example.test/approved.jpg',fit='contain',
        primary_scene='wall',scenes=array['wall'];
      update product_discovery_selections set configuration='{}';
      update provider_product_mappings set external_configuration='{}',external_id='sample';
      update product_discovery_candidates set external_id='sample',session_id=id;
      insert into product_discovery_sessions select id,product_id,'{}' from product_variants;
      insert into art_assets select id,'public','ready','mockup','/images/test.jpg' from product_variants;
      insert into product_variant_assets select id,id,'gallery',true,now() from product_variants where id=md5(product_id::text||'1')::uuid;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20270208_print_market.sql',import.meta.url),'utf8'))
    const before=await page(24,{sort:'price'})
    await db.exec(await readFile(new URL('../supabase/migrations/20270209_print_collection_index.sql',import.meta.url),'utf8'))
    const index=await page(null,{sort:'price'})
    assert.equal(index.items.length,54)
    assert.deepEqual(printWindow(index,24,24),before)
    for(const offset of [0,24,48,72]){
      assert.deepEqual(printWindow(index,offset,24),await page(offset,{sort:'price'}))
    }
    const previews=async()=>Number((await db.query('select count(*) n from fine_art_studio_default_mockups(array(select id from product_variants))')).rows[0].n)
    assert.equal(await previews(),54)
    assert.equal((await page(0,{border:'0'})).total,54)
    assert.equal((await page(0,{type:'fineArt'})).total,54)
    assert.equal((await page(0,{type:'metal'})).total,1)
    assert.equal((await page(0,{},'US')).total,0)
    assert.deepEqual((await page(0,{},'US')).countries,['MX'])
    assert.equal((await wall(0,{...filters,border:'0'})).total,53)
    const oldWall=await wall(24,{...filters,border:'0'})
    await db.exec(await readFile(new URL('../supabase/migrations/20270210_wall_collection_index.sql',import.meta.url),'utf8'))
    const wallIndex=await wall(null,{...filters,border:'0'})
    assert.equal(wallIndex.ids.length,53)
    assert.deepEqual(await wall(24,{...filters,border:'0'}),oldWall)
    assert.deepEqual(wallIndex.ids.slice(24,48),oldWall.ids)
    assert.deepEqual(wallIndex.facets,oldWall.facets)
    assert.equal((await wall(null,{orientation:'landscape'})).total,0)
    await db.exec(await readFile(new URL('../supabase/migrations/20270211_print_variant_borders.sql',import.meta.url),'utf8'))
    await db.exec("insert into product_variant_attribute_values(variant_id,attribute_code,text_value) select id,'jbu_border',case when id=md5(product_id::text||'1')::uuid then '5 %' else '10 mm' end from product_variants")
    assert.equal((await page(0,{border:'percent:5'})).total,54)
    assert.equal((await page(0,{border:'0'})).total,0)
    assert.equal((await wall(null,{border:'10'})).total,53)
    assert.equal((await wall(null,{border:'percent:5'})).total,53)
    assert.equal((await wall(null,{border:'0'})).total,0)
    await db.exec("update wall_art_mockups set source_url='https://example.test/unverified.jpg'")
    assert.equal(await previews(),0)
  }finally{await db.close()}
})

test('missing query parameters and campaign tracking do not fragment page keys',()=>{
  const params=printParams({type:undefined,sort:[],q:['ink','other'],utm_source:'ad'})
  assert.equal(params.toString(),'q=ink&utm_source=ad')
  const args=printArguments(JSON.parse(collectionQuery(params,'MX','MXN','es')),['us',' MX','MX'],0)
  assert.deepEqual(args,{_country:'MX',_currency:'MXN',_countries:['MX','US'],_filters:{q:'ink'},_offset:0})
})

test('retry cancellation once and preserve permanent PostgREST errors',async()=>{
  let attempts=0
  assert.equal(await readPrintStage('print_collection_page',async()=>{
    if(!attempts++)throw {code:'57014',message:'cancelled'}
    return 24
  }),24)
  assert.equal(attempts,2)
  attempts=0
  const error={code:'PGRST202',message:'missing',hint:'signature',details:'schema'}
  await assert.rejects(readPrintStage('rpc',()=>{ attempts++; throw error }),{...error,stage:'rpc'})
  assert.equal(attempts,1)
})

test('the RPC deadline does not start a second full timeout',async()=>{
  let calls=0
  await assert.rejects(readPrintStage('print_collection_page',()=>{
    calls++
    throw {code:'',message:'TimeoutError: The operation was aborted due to timeout'}
  }),/TimeoutError/)
  assert.equal(calls,1)
})

test('wall gallery retries a database cancellation within its budget but never a local timeout',async t=>{
  let calls=0
  const start=Date.now()
  t.mock.method(Date,'now',()=>start+(calls ? 8200 : 0))
  const result=await readPrintStage('wall_collection_page',()=>{
    if(!calls++)throw {code:'57014',message:'canceling statement due to statement timeout'}
    return 'recovered'
  })
  assert.equal(result,'recovered')
  assert.equal(calls,2)
  await assert.rejects(readPrintStage('wall_collection_page',()=>{
    calls++
    throw new Error('TimeoutError: The operation was aborted due to timeout')
  }),/TimeoutError/)
  assert.equal(calls,3)
})
