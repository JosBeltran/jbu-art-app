// Optional isolated integration test. Run from the repository root with
// @electric-sql/pglite available locally. Never connects to Supabase.
import {randomUUID} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {verifiedGallery} from '../../lib/productCatalog/commercialGallery.js'
const db=new PGlite()
const a={
  id:randomUUID(),product_id:randomUUID(),artwork_id:randomUUID(),artwork_print_id:randomUUID(),sku:'fixture',
  mappings:[{provider_code:'gelato',external_variant_id:'acrylic-500x400'}],
  attrs:[{attribute_code:'jbu_border',text_value:'0 %'}],
}
const config={attributes:a.attrs.map(x=>({code:x.attribute_code,value:x.text_value??x.number_value??x.boolean_value??x.enum_value})),providerMappings:a.mappings.map(x=>({provider:x.provider_code,variant:x.external_variant_id}))}
await db.exec(`
create role anon;create role authenticated;create role service_role;
create table product_variants(id uuid primary key,product_id uuid,status text,artwork_print_id uuid);
create table products(id uuid,family_code text);
create table artwork_products(product_id uuid,artwork_id uuid,is_primary bool);
create table provider_product_mappings(product_variant_id uuid,provider_code text);
create table wall_art_mockups(variant_id uuid,width_mm numeric,height_mm numeric,border_mm numeric,fit text);
create table art_assets(id uuid default gen_random_uuid(),artwork_id uuid,asset_type text,visibility text,public_url text,processing_status text default 'ready');
create table product_variant_assets(variant_id uuid,asset_id uuid,role text,is_primary bool,display_order int,source text,configuration_snapshot jsonb,alt_es text,alt_en text,verified_at timestamptz,verified_by uuid,primary key(variant_id,asset_id,role));
create unique index one_primary on product_variant_assets(variant_id) where is_primary;
create table product_catalog_audit(actor_id uuid,operation text,subject_id uuid);
create function fine_art_image_configuration(uuid) returns jsonb language sql as $$select '${JSON.stringify(config)}'::jsonb$$;
create function fine_art_studio_default_mockups(uuid[]) returns table(variant_id uuid,source_url text) language sql as $$select unnest($1),'preview.webp'::text$$;
insert into product_variants values('${a.id}','${a.product_id}','active','${a.artwork_print_id}');
insert into products values('${a.product_id}','acrylic');
insert into artwork_products values('${a.product_id}','${a.artwork_id}',true);
insert into provider_product_mappings values('${a.id}','gelato');
insert into wall_art_mockups values('${a.id}',500,400,0,'contain');
`)
await db.exec(fs.readFileSync('supabase/migrations/20270303_variant_gallery.sql','utf8'))
const edit=async(action,params={})=>(await db.query('select edit_variant_gallery($1,$2,$3,$4) result',[a.artwork_id,a.id,action,{url:'/photo.webp',thumb:'/thumb.webp',card:'/card.webp',altEs:'El Músico',altEn:'The Musician',origin:'gelato',authorized:true,...params}])).rows[0].result.id
const row={id:a.id,sku:a.sku,status:'active',artwork_print_id:a.artwork_print_id,products:{family_code:'acrylic',artwork_products:[{artworks:{id:a.artwork_id}}]},wall_art_mockups:{width_mm:500,height_mm:400,border_mm:0,fit:'contain',source_url:'/preview.webp'},provider_product_mappings:a.mappings,product_variant_attribute_values:a.attrs,default_commercial_mockup:{source_url:'/preview.webp'}}
async function read(){
row.product_variant_assets=(await db.query('select l.*,to_jsonb(a.*) art_assets from product_variant_assets l join art_assets a on a.id=l.asset_id order by l.display_order')).rows
return verifiedGallery(row)}
await read()
await assert.rejects(edit('add',{authorized:false}),/invalid_image/)
await assert.rejects(edit('add',{origin:'prodigi'}),/provider_mismatch/)
const first=await edit('add')
await read()
await edit('primary',{asset:first})
assert.equal((await read())[0].primary,true)
assert.equal(verifiedGallery(row,true)[0].url,'/card.webp')
await edit('add',{url:'/extra.webp',thumb:'/extra.webp'})
const third=await edit('add',{url:'/third.webp'})
await edit('up',{asset:third})
assert.equal((await read())[1].url,'/third.webp')
await edit('down',{asset:third})
assert.equal((await read())[1].url,'/extra.webp')
await edit('remove',{asset:third})
await read()
await edit('replace',{asset:first,url:'/replacement.webp'})
assert.equal((await read())[0].url,'/replacement.webp')
row.wall_art_mockups.border_mm=40
assert.equal(verifiedGallery(row).length,0)
await edit('reset')
assert.ok(!(await read()).some(x=>x.primary))
assert.deepEqual((await db.query('select * from product_variants')).rows,[{id:a.id,product_id:a.product_id,status:'active',artwork_print_id:a.artwork_print_id}])
console.log('Variant gallery checks passed')
await db.close()
