import assert from 'node:assert/strict'

export async function exerciseCuration(db,migration,actor){
  const query=async(sql,params)=>(await db.query(sql,params)).rows
  await db.exec('begin')
  try {
    await db.exec('create schema jbu_print_index; create table jbu_print_index.pending(id bigint primary key)')
    const market=await migration('20270106_studio_gelato_markets.sql')
    await db.exec(market.slice(market.indexOf('create or replace function public.fine_art_variant_problems'),market.lastIndexOf('notify')))
    const listed=await migration('20270105_fine_art_status_listings.sql')
    await db.exec(listed.slice(listed.indexOf('create function'),listed.indexOf('create or replace function')))
    await db.exec(await migration('20270302_curation_on_demand.sql'))
    await db.exec(`
      alter table artwork_prints add column if not exists currency text;
      create temporary table batch as select i,gen_random_uuid() art,gen_random_uuid() product,
        gen_random_uuid() variant,gen_random_uuid() session,gen_random_uuid() candidate from generate_series(1,21) i;
      insert into artworks(id,title,sku,primary_image_url,status,allows_prints)
        select art,'Art '||i,'CURTEST'||i,'https://example.org/'||i||'.jpg','AVAILABLE',true from batch;
      alter table batch add column pid uuid;
      update batch set pid=(select id from artwork_prints where artwork_id=art and size_code='A2' limit 1);
      update artwork_prints set finish='FINE_ART' where id in (select pid from batch);
      update artwork_prints set border_unit='percent',border_value=5 where id in (select pid from batch where i<=2);
      insert into products(id,sku,family_code,title_es,title_en,description_es,description_en,status)
        select product,'TESTP'||i,'canvas','Tela','Canvas','Tela','Canvas','published' from batch;
      insert into artwork_products(artwork_id,product_id,relationship_type,is_primary) select art,product,'derived',true from batch;
      insert into product_variants(id,product_id,sku,status,fulfillment_type,inventory_policy,allowed_countries,artwork_print_id)
        select variant,product,'TESTV'||i,'active','provider','made_to_order',array['MX'],pid from batch;
      insert into wall_art_mockups(variant_id,source_url,scenes,primary_scene,fit,width_mm,height_mm,border_mm)
        select variant,'https://example.org/'||i||'.jpg',array['gallery'],'gallery','contain',420,594,case when i<=2 then 21 else 0 end from batch;
      insert into product_discovery_sessions(id,artwork_id,created_by,criteria)
        select session,art,'${actor}',jsonb_build_object('countries',array['MX'],'workflow','wall_art','previewImage',jsonb_build_object('url','https://example.org/'||i||'.jpg')) from batch;
      insert into product_discovery_candidates(id,session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
        select candidate,session,'gelato','fixture-canvas','fixture-canvas','{"catalogId":"canvas","variant":{"widthMm":420,"heightMm":594}}' from batch;
      insert into product_discovery_selections(candidate_id,configuration,product_variant_id,approved_by,artwork_print_id)
        select candidate,'{}',variant,'${actor}',pid from batch;
      insert into provider_product_mappings(product_variant_id,provider_code,external_id,external_variant_id)
        select variant,'gelato','fixture-canvas','fixture-canvas' from batch;
      insert into product_variant_attribute_values(variant_id,attribute_code,text_value)
        select variant,'size','A2' from batch;
      insert into price_books(code,name,country,currency,status) values('cur-test','Test','MX','MXN','active');
      insert into price_book_entries(price_book_id,product_variant_id,amount_minor,status,approved_by,approved_at)
        select id,variant,99000,'active','${actor}',now() from batch,price_books where code='cur-test';
      insert into provider_quotes(candidate_id,country,currency,manufacturing_minor,shipping_minor,tax_minor,expires_at,created_by)
        select candidate,'MX','MXN',40000,5000,5000,now()+interval '1 hour','${actor}' from batch where i=1;
      insert into curation_rates(source_id,signature,quote_id,margin_bps,authorized_by,enabled)
        select variant,(select signature from curation_specs where id=variant),q.id,5000,'${actor}',true from batch join provider_quotes q on q.candidate_id=candidate;
    `)
    const ids=(await query('select variant from batch order by i')).map(x=>x.variant)
    const sql="select * from match_curation($1,$2,'MX','MXN',md5(random()::text)||md5(random()::text))"
    const run=targets=>query(sql,[ids[0],targets])
    if(process.env.CURATION_BENCH){
      const {writeFile}=await import('node:fs/promises')
      await db.exec("insert into artworks(id,title,sku,allows_prints) select gen_random_uuid(),'Control','BACKGROUND'||i,true from generate_series(1,300) i; analyze")
      const metrics=[]
      for(const n of [1,2,4,5,10,20])for(const mode of ['existing','mixed','missing']){
        await db.exec('savepoint scenario')
        const count=mode==='existing'?n:mode==='mixed'?1+Math.ceil((n-1)/2):1
        await db.query("update artwork_prints set border_unit='percent',border_value=5 where id in (select pid from batch where i<=$1)",[count])
        await db.query("update artwork_prints set border_unit='none',border_value=0 where id in (select pid from batch where i>$1)",[count])
        const targets=ids.slice(1,n)
        const execute=async()=>{
          const start=performance.now()
          const matched=targets.length ? await run(targets) : []
          assert.equal(matched.filter(row=>row.resolved).length,n-1)
          const available=targets.length ? await query('select * from curation_purchase_ids($1)',[matched.map(row=>row.resolved)]) : []
          assert.equal(available.length,n-1)
          return {ms:+(performance.now()-start).toFixed(2),bytes:Buffer.byteLength(JSON.stringify([matched,available]))}
        }
        const first=await execute()
        const times=[]
        for(let i=0;i<20;i++)times.push((await execute()).ms)
        times.sort((a,b)=>a-b)
        const parallel=await Promise.all([execute(),execute(),execute()])
        assert.equal((await query('select * from curation_offers')).length,n-count)
        metrics.push({n,mode,prints:(await query('select count(*) from artwork_prints'))[0].count,cold:first.ms,p50:times[9],p95:times[18],queued3:parallel[2].ms,bytes:first.bytes,queries:targets.length?2:0,rss:process.memoryUsage().rss})
        if(n===20 && mode==='missing'){
          const plan=await query('explain (analyze,buffers) '+sql,[ids[0],targets])
          const lookup=await query('explain (analyze,buffers) select * from curation_specs where artwork_id=any($1)',[(await query('select art from batch')).map(row=>row.art)])
          await writeFile('docs/curation-plan.txt',[...plan,...lookup].map(row=>row['QUERY PLAN']).join('\n')+'\n')
        }
        await db.exec('rollback to scenario')
      }
      await writeFile('docs/curation-after.json',JSON.stringify(metrics,null,2)+'\n')
    }
    await db.exec("savepoint dimensions; update wall_art_mockups set width_mm=600 where variant_id=(select variant from batch where i=3)")
    assert.equal((await run([ids[2]]))[0].outcome,'incompatible')
    await db.exec('rollback to dimensions')
    assert.equal((await query("select has_function_privilege('anon','match_curation(uuid,uuid[],text,text,text)','execute') permitted"))[0].permitted,false)
    const rows=await run(ids.slice(1,4))
    assert.deepEqual(rows.map(r=>r.outcome).sort(),['existing','generated','generated'])
    assert.equal(rows.find(r=>r.outcome==='existing').resolved,ids[1])
    const purchase=[ids[0],...rows.map(r=>r.resolved)]
    const offers=await query('select * from curation_purchase_ids($1)',[purchase])
    assert.equal(offers.length,4)
    assert.deepEqual(offers.flatMap(x=>x.offers?.map(o=>o.amount) || []),[100000,100000])
    assert.equal((await query('select distinct source_url from wall_art_mockups where variant_id=any($1) and border_mm=21',[purchase])).length,4)
    assert.deepEqual((await run(ids.slice(1,4))).map(x=>x.outcome).sort(),['existing','reused','reused'])
    assert.equal((await query('select * from curation_offers')).length,2)
    assert.deepEqual((await run(purchase.slice(1))).map(x=>x.outcome).sort(),['existing','reused','reused'])
    assert.equal((await query('select * from public_listed_fine_art_variant_ids(null,$1)',[purchase])).length,2)
    assert.equal((await query('select * from fine_art_studio_default_mockups($1)',[purchase])).length,4)
    assert.equal((await query('select * from provider_product_mappings where product_variant_id=any($1) and (enabled or production_asset_id is not null)',[purchase])).length,0)
    assert.deepEqual((await query(sql,[rows.find(row=>row.outcome==='generated').resolved,[ids[1]]])).map(row=>row.outcome),['existing'])
    await db.exec('savepoint market_check')
    await assert.rejects(query(sql.replace("'MX','MXN'","'US','USD'"),[ids[0],ids.slice(1,4)]),/source_unavailable/)
    await db.exec('rollback to market_check')
    await db.exec('update curation_rates set enabled=false')
    assert.equal((await query('select * from curation_purchase_ids($1)',[purchase])).length,2)
  } finally {await db.exec('rollback')}
}
