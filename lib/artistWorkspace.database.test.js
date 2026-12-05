import {test} from 'bun:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
test('service-only draft wrappers reject cross-artist records and preserve active prints',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create table user_roles(user_id uuid,role text);create table artist_profiles(profile_id uuid,is_active boolean,approved_at timestamptz);
      create table artworks(id uuid primary key,artist_profile_id uuid);create table products(id uuid primary key,created_by uuid,artist_profile_id uuid);
      create table product_discovery_sessions(id uuid primary key,created_by uuid,artwork_id uuid,state text);
      create table artwork_products(product_id uuid,artwork_id uuid);create table artwork_print_sizes(code text primary key);
      create table artwork_prints(id uuid default gen_random_uuid(),artwork_id uuid,size text,size_code text,orientation text,is_active boolean,is_available boolean,price numeric,edition_type text);
      create function save_wall_art_studio(uuid,uuid,jsonb) returns uuid[] language plpgsql as $$declare new_product uuid:=gen_random_uuid();begin
        insert into products values(new_product,$1,null);insert into artwork_products select new_product,s.artwork_id from product_discovery_sessions s where s.id=$2;return array[new_product];end $$;`)
    await db.exec(await readFile(process.env.ARTIST_MIGRATION_PATH || new URL('../supabase/migrations/20261205232046_1c7c9990-4aab-475f-ad6c-5f119831d5a9.sql',import.meta.url),'utf8'))
    await db.exec(await readFile(process.env.ARTIST_MIGRATION_FIX_PATH || new URL('../supabase/migrations/20261205235100_cc48c2b1-451e-44c7-9119-3a828a942aaf.sql',import.meta.url),'utf8'))
    await db.exec(await readFile(process.env.ARTIST_MIGRATION_SAVE_FIX_PATH || new URL('../supabase/migrations/20261205235233_92c0d0ad-4d5b-4f0f-84cb-d2201c019a2c.sql',import.meta.url),'utf8'))
    const actor='10000000-0000-4000-8000-000000000001',art='20000000-0000-4000-8000-000000000001',other='30000000-0000-4000-8000-000000000001',session='40000000-0000-4000-8000-000000000001'
    await db.query(`insert into user_roles values($1,'artist');`,[actor])
    await db.query(`insert into artist_profiles values($1,true,now());`,[actor])
    await db.query(`insert into artworks values($1,$2),($3,$3);`,[art,actor,other])
    await db.query(`insert into product_discovery_sessions values($1,$2,$3,'open');`,[session,actor,art])
    await db.exec(`insert into artwork_print_sizes values('A4'),('A3');`)
    await assert.rejects(db.query(`select artist_prepare_print_sizes($1,$2,array['A4'],'portrait')`,[actor,other]),/artist_artwork_required/)
    await db.query(`select artist_prepare_print_sizes($1,$2,array['A4'],'portrait')`,[actor,art])
    let rows=(await db.query('select * from artwork_prints')).rows
    assert.equal(rows.length,1);assert.equal(rows[0].is_active,false);assert.equal(rows[0].is_available,false);assert.equal(Number(rows[0].price),0)
    await db.exec('update artwork_prints set is_active=true,is_available=true,price=500;')
    await db.query(`select artist_prepare_print_sizes($1,$2,array['A4','A3'],'portrait')`,[actor,art])
    rows=(await db.query('select * from artwork_prints order by size_code')).rows
    const existing=rows.find(r=>r.size_code==='A4');assert.equal(existing.is_active,true);assert.equal(Number(existing.price),500)
    const result=await db.query(`select artist_save_wall_art_studio($1,$2,'[{}]') ids`,[actor,session])
    assert.equal(result.rows[0].ids.length,1)
    assert.equal((await db.query('select artist_profile_id from products')).rows[0].artist_profile_id,actor)
    assert.equal((await db.query(`select has_function_privilege('authenticated','artist_save_wall_art_studio(uuid,uuid,jsonb)','execute') allowed`)).rows[0].allowed,false)
    assert.equal((await db.query(`select has_function_privilege('service_role','artist_save_wall_art_studio(uuid,uuid,jsonb)','execute') allowed`)).rows[0].allowed,true)
  }finally{await db.close()}
})