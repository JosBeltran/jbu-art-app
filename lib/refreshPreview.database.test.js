import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

test('preview refresh locks the source, preserves master and switches only matching mockups',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table artworks(id uuid,primary_image_url text,status text);
      create table artwork_prints(id uuid,artwork_id uuid,image_url text,size_code text,orientation text,border_unit text,
        border_value numeric,print_gallery_image_id uuid,print_provenance_image_id uuid,preview_width_px int,
        preview_height_px int,preview_is_prepared boolean,paper_type text);
      create table print_asset_generations(revision_id uuid default gen_random_uuid(),print_id uuid,is_current boolean default true,
        production_file_path text,production_status text,request_id uuid,size text,artwork_id uuid,preview_image_url text,
        source_image_ref jsonb,border_mode text,effective_dpi integer,generated_by uuid,layout jsonb);
      create unique index current_print on print_asset_generations(print_id) where is_current;
      create table print_master_jobs(print_id uuid,state text);
      create table wall_art_mockups(variant_id uuid,source_url text,fit text,border_mm numeric);
      create table product_variants(id uuid,artwork_print_id uuid);
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20270205_refresh_primary_preview.sql',import.meta.url),'utf8'))
    const [art,id,rev,actor]=Array.from({length:4},()=>crypto.randomUUID())
    const url='https://example.org/storage/v1/object/public/artworks/print-previews/'+art+'/a1/'+id+'/v2/preview.webp'
    await db.query("insert into artworks values($1,'current','SOLD')",[art])
    await db.query("insert into artwork_prints values($1,$2,'old','A1','portrait','percent',10)",[id,art])
    await db.query("insert into print_asset_generations values($1,$2,true,'private.jpg','MASTER_READY')",[rev,id])
    await db.query('insert into product_variants values($1,$1)',[id])
    await db.query("insert into wall_art_mockups values($1,'old','contain',59.4),($1,'custom','cover',0)",[id])
    const pending=async()=> (await db.query('select primary_preview_pending from artwork_prints where id=$1',[id])).rows[0].primary_preview_pending
    await db.query("update artworks set primary_image_url='current' where id=$1",[art])
    await db.query("update artwork_prints set paper_type='Matte' where id=$1",[id])
    assert.equal(await pending(),false)
    await db.query('insert into artwork_prints(id,artwork_id) values($1,$2)',[actor,actor])
    await db.query('insert into artwork_prints(id,artwork_id,print_gallery_image_id) values($1,$2,$1)',[rev,art])
    await db.query("update artworks set primary_image_url='new' where id=$1",[art])
    assert.equal(await pending(),true)
    assert.equal((await db.query('select count(*)::int n from artwork_prints where primary_preview_pending')).rows[0].n,1)
    const save=(source,master=true)=>db.query(`select refresh_artwork_print_preview($1,$2,'A1','portrait',10,'percent',
      $3,'old',$4,509,720,$5,$6,$7,repeat('a',64),'{"effectiveDpi":170}') n`,[art,id,source,url,rev,master,actor])
    await assert.rejects(save('stale'),/preview_changed/)
    assert.equal(await pending(),true)
    await db.exec('begin')
    assert.equal((await save('new')).rows[0].n,1)
    assert.equal(await pending(),false)
    assert.deepEqual((await db.query('select revision_id,production_file_path from print_asset_generations where is_current')).rows,
      [{revision_id:rev,production_file_path:'private.jpg'}])
    assert.equal((await db.query('select source_url from wall_art_mockups where fit=\'contain\'')).rows[0].source_url,url)
    await db.exec("rollback;update print_asset_generations set production_file_path=null,production_status='PREVIEW_ONLY'")
    await save('new',false)
    assert.equal((await db.query("select count(*)::int n from print_asset_generations where is_current and preview_image_url=$1",[url])).rows[0].n,1)
    await assert.rejects(save('new',false),/preview_changed/)
  }finally{await db.close()}
})
