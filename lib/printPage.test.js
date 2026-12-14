import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {appendPage,collectionQuery} from './printPage.js'

test('market and filters reset the list and stale or duplicate pages cannot mix',()=>{
  const params=new URLSearchParams('page=8&framing=unframed&frameColor=black&sort=title')
  const key=collectionQuery(params,'MX','MXN','es')
  assert.deepEqual(JSON.parse(key).filters,{framing:'unframed',sort:'title',lang:'es'})
  const current={key,next:24,records:[{artworkSku:'a'}]}
  const next={key,offset:24,next:null,records:[{artworkSku:'a'},{artworkSku:'b'}]}
  assert.equal(appendPage(current,{...next,key:collectionQuery(params,'US','USD','en')}),current)
  assert.equal(appendPage(current,{...next,offset:48}),current)
  assert.deepEqual(appendPage(current,next).records,next.records)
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
  }finally{await db.close()}
})
