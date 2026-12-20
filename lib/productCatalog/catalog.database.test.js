import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { scheduledSupplierSync, advanceSupplierSync } from './supplierSync.server.js'
import { normalizeSupplierEntries } from './supplierCatalog.js'
import { PGlite } from '@electric-sql/pglite'

const art = '10000000-0000-4000-8000-000000000001'
const print = '10000000-0000-4000-8000-000000000002'
const actor = '10000000-0000-4000-8000-000000000003'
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
  '20270114_curated_guest_checkout.sql',
  '20270116_guest_catalog_checkout.sql',
  '20270117_open_print_aftercare.sql',
  '20270119_print_notification_attempts.sql',
  '20270118_catalog_gelato_drafts.sql',
]
const db = new PGlite()
const migration = file => readFile(new URL('../../supabase/migrations/' + file, import.meta.url), 'utf8')
let discoveryFixtureUpgraded=false
const one = async (sql, params) => {
  // These legacy SQL tests predate the source-ID input. Resolve that input in the
  // fixture exactly as the service does; the dedicated migration tests assert
  // rejection of missing, stale and cross-artwork IDs.
  if(discoveryFixtureUpgraded && /^select save_wall_art_studio\(/.test(sql) && params?.[2]) {
    const payload=JSON.parse(params[2])
    for(const product of payload)for(const item of product.variants || [])if(!item.artworkPrintId) {
      const source=(await db.query(`select p.id from product_discovery_candidates c
        join product_discovery_sessions s on s.id=c.session_id
        join provider_catalog_variants supplier using(provider_code,external_id,external_variant_id)
        join artwork_prints p on p.artwork_id=s.artwork_id and p.is_active
        join artwork_print_sizes preset on preset.code=p.size_code
        left join print_asset_generations g on g.print_id=p.id and g.is_current and g.production_file_path is not null
        where c.id=$1
        and abs(preset.width_mm-least((coalesce(c.catalog_snapshot->'variant',supplier.specification)->>'widthMm')::numeric,
          (coalesce(c.catalog_snapshot->'variant',supplier.specification)->>'heightMm')::numeric))<=1
        and abs(preset.height_mm-greatest((coalesce(c.catalog_snapshot->'variant',supplier.specification)->>'widthMm')::numeric,
          (coalesce(c.catalog_snapshot->'variant',supplier.specification)->>'heightMm')::numeric))<=1
        order by (g.production_file_path is not null) desc,p.id limit 1`,[item.candidateId])).rows[0]
      if(source)item.artworkPrintId=source.id
    }
    params=[...params];params[2]=JSON.stringify(payload)
  }
  return (await db.query(sql,params)).rows[0]
}
async function upgradeDiscoveryFixture() {
  await db.exec(`
    alter table product_variants drop column artwork_print_id;
    create function save_admin_artwork_print(jsonb,boolean) returns jsonb language sql as $$select $1$$;
    alter table artwork_prints add column image_url text;
  `)
  await db.exec(await migration('20261228_artwork_print_discovery_sizes.sql'))
  await db.exec(`alter table artwork_prints add column orientation text default 'portrait',add column border_unit text default 'none',add column border_value numeric default 0,add column preview_is_prepared boolean default false,add column print_gallery_image_id uuid,add column print_provenance_image_id uuid;`)
  // Enable catalog sizes for supplier-contract fixtures. These records have no
  // masters; source files and production eligibility are tested independently.
  await db.exec(`
    create function fixture_enable_print_sizes() returns trigger language plpgsql as $$
    begin
      insert into artwork_prints(id,artwork_id,title,size,size_code,is_active,edition_type)
        select gen_random_uuid(),new.id,'Fixture '||code,code,code,true,'OPEN' from artwork_print_sizes;
      return new;
    end $$;
    create trigger fixture_enable_print_sizes after insert on artworks for each row execute function fixture_enable_print_sizes();
    insert into artwork_prints(id,artwork_id,title,size,size_code,is_active,edition_type)
      select gen_random_uuid(),a.id,'Fixture '||s.code,s.code,s.code,true,'OPEN' from artworks a cross join artwork_print_sizes s;
  `)
  await db.exec('create table if not exists artwork_images(id uuid,artwork_id uuid,image_url text);create table if not exists provenance_event_images_public(id uuid,artwork_id uuid,image_url text)')
  await db.exec(await migration('20270101_studio_default_commercial_mockup.sql'))
  await db.exec(await migration('20261205083616_4e9ad03e-83a3-466b-9828-8bda51df89b2.sql'))
  discoveryFixtureUpgraded=true
}

before(async () => {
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
    create table guest_open_print_checkouts(order_id uuid,email_sent_at timestamptz,email_state text);
    create table print_order_preparations(item_id uuid,revision_id uuid,state text);
    create table print_asset_generations(revision_id uuid,production_file_path text, artwork_id uuid, print_id uuid,
      size text, is_current boolean, production_status text, layout jsonb, effective_dpi int, generated_at timestamptz default now(), master_approved_at timestamptz, master_source_ref jsonb);
    grant select on artworks,artwork_prints,orders,order_items,print_order_preparations,print_asset_generations to service_role;
    insert into artworks(id,title,sku,status,allows_prints,base_price_mxn,calculated_price_mxn)
      values('${art}','Mar','MAR','AVAILABLE',true,1300,1450);
    insert into artwork_prints(id,artwork_id,title,sku,price,size,paper_type,finish,edition_type)
      values('${print}','${art}','Mar print','MAR-P',400,'A3','Cotton','MATTE','OPEN');
  `)
  for (const file of migrations) {
    if (file==='20270117_open_print_aftercare.sql')
      await db.exec('alter table product_variants add column artwork_print_id uuid references artwork_prints(id)')
    await db.exec(await migration(file))
  }
})
after(() => db.close())

test('the migrations preserve legacy rows and repeatably import reference-only amounts', async () => {
  await db.exec(await migration(migrations[1]))
  const prices = await db.query('select amount_minor,status from price_book_entries order by amount_minor')
  assert.deepEqual(prices.rows.map(row => [Number(row.amount_minor), row.status]), [[40000,'reference'],[130000,'reference']])
  assert.equal((await one('select price from artwork_prints where id=$1', [print])).price, '400')
  assert.equal((await one('select count(*)::integer as n from artwork_products where artwork_id=$1', [art])).n, 2)
  await assert.rejects(db.exec('set role anon; select * from price_books'), /permission denied/)
  await db.exec('reset role')
})

test('product drafts can be independent and protected operations enforce SQL eligibility', async () => {
  const product = JSON.stringify({ sku: 'NEW', family: 'fine_art_print', titleEs: 'Mar' })
  const variant = JSON.stringify({ sku: 'NEW-A3', fulfillmentType: 'manual', inventoryPolicy: 'made_to_order' })
  const { result } = await one('select create_catalog_product_draft($1,$2,$3,null,null,null) as result', [actor, product, variant])
  assert.ok(result.product_id)
  assert.equal((await one('select count(*)::integer as n from artwork_products where product_id=$1', [result.product_id])).n, 0)
  await one('select review_catalog_product($1,$2)', [actor, result.product_id])
  assert.equal((await one('select status from products where id=$1', [result.product_id])).status, 'pending_review')
  await assert.rejects(one('select prepare_catalog_fulfillment($1,$2,$3)', [actor, print, print]), /fulfillment_not_eligible/)
  await assert.rejects(one('select claim_catalog_fulfillment($1,$2)', [actor, print]), /fulfillment_already_claimed/)
})

test('paid print claim requires a valid mapping, matching production revision and fresh approved quote', async () => {
  const variant = (await one('select id from product_variants where legacy_print_id=$1', [print])).id
  await db.exec(`
    insert into provider_catalog_products(provider_code,external_id,title) values('gelato','paper','Paper');
    insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku)
      values('gelato','paper','paper','paper');
  `)
  const { id: asset } = await one(`insert into art_assets(artwork_id,asset_type,visibility,storage_bucket,storage_path)
    values($1,'production_derivative','private','print-masters','prepared.jpg') returning id`, [art])
  const { id: mapping } = await one(`insert into provider_product_mappings(product_variant_id,provider_code,external_id,external_variant_id)
    values($1,'gelato','paper','paper') returning id`, [variant])
  await one("select enable_catalog_provider_mapping($1,$2,$3,array['MX'])", [actor, mapping, asset])
  const { id: order } = await one(`insert into orders(id,shipping_address,stripe_session_id,payment_method,payment_status,status)
    values(gen_random_uuid(),'{"country":"MX"}','cs_test_fixture','stripe','PENDING','PENDING') returning id`)
  const { id: item } = await one(`insert into order_items(id,order_id,print_variant_id,title_snapshot,unit_price_mxn,quantity)
    values(gen_random_uuid(),$1,$2,'Print',400,1) returning id`, [order, print])
  await one("insert into print_order_preparations values($1,$2,'READY')", [item, asset])
  await one("insert into print_asset_generations values($1,'prepared.jpg')", [asset])
  await assert.rejects(one('select prepare_catalog_fulfillment($1,$2,$3)', [actor, item, mapping]), /fulfillment_not_eligible/)
  await one("update orders set payment_status='PAID' where id=$1", [order])
  const { id: job } = await one('select prepare_catalog_fulfillment($1,$2,$3) as id', [actor, item, mapping])
  assert.equal((await one('select prepare_catalog_fulfillment($1,$2,$3) as id', [actor, item, mapping])).id, job)
  await assert.rejects(one('select claim_catalog_fulfillment($1,$2)', [actor, job]), /fulfillment_already_claimed/)
  const { id: session } = await one('insert into product_discovery_sessions(created_by) values($1) returning id', [actor])
  const { id: candidate } = await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id)
    values($1,'gelato','paper','paper') returning id`, [session])
  const { id: quote } = await one(`insert into provider_quotes(candidate_id,country,currency,manufacturing_minor,shipping_minor,expires_at,options,created_by)
    values($1,'MX','MXN',100,100,now()+interval '15 minutes',
      jsonb_build_object('quantity',1,'attributes','{}'::jsonb,'methods','[{"method":"standard","shippingMinor":100}]'::jsonb,
        'fulfillmentJobId',$3::text,'destinationVersion',catalog_fulfillment_quote_context($3::uuid)->>'destinationVersion'),$2)
        returning id`, [candidate, actor, job])
  await one("select approve_catalog_fulfillment($1,$2,$3,'standard')", [actor, job, quote])
  await one("update provider_quotes set quoted_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where id=$1", [quote])
  await assert.rejects(one('select claim_catalog_fulfillment($1,$2)', [actor, job]), /quote_expired_or_mismatched/)
  await one("update provider_quotes set expires_at=now()+interval '15 minutes' where id=$1", [quote])
  await one(`update orders set shipping_address='{"country":"MX","city":"Changed"}' where id=$1`, [order])
  await assert.rejects(one('select claim_catalog_fulfillment($1,$2)', [actor, job]), /quote_expired_or_mismatched/)
  await one(`update orders set shipping_address='{"country":"MX"}' where id=$1`, [order])
  const draft = await one('select reserve_gelato_draft($1,$2) as data', [actor, job])
  assert.equal(draft.data.storagePath, 'prepared.jpg')
  const reserved = await one('select state,gelato_create_attempted_at from catalog_fulfillment_jobs where id=$1',[job])
  assert.equal(reserved.state,'approved')
  assert.ok(reserved.gelato_create_attempted_at)
  await assert.rejects(one('select reserve_gelato_draft($1,$2)', [actor, job]), /fulfillment_already_claimed/)
  const { data } = await one('select claim_catalog_fulfillment($1,$2) as data', [actor, job])
  assert.equal(data.storagePath, 'prepared.jpg')
  assert.equal(data.quoteCurrency, 'MXN')
  await assert.rejects(one('select claim_catalog_fulfillment($1,$2)', [actor, job]), /fulfillment_already_claimed/)

  // A Product Studio sale freezes its commercial variant and does not have a legacy print_variant_id.
  await one('update product_variants set artwork_print_id=$1 where id=$2',[print,variant])
  await one("update print_asset_generations set print_id=$1,production_status='MASTER_READY',master_approved_at=now() where revision_id=$2",[print,asset])
  const {id:checkout}=await one(`insert into fine_art_checkouts(buyer_id,country,currency,lines,stripe_session_id)
    values(null,'MX','MXN',$1,'cs_test_aftercare') returning id`,[JSON.stringify([{
      artworkId:art,variantId:variant,title:'Mar',sku:'MAR',quantity:1,amountMinor:40000,image:'/mar.webp',
      editionType:'OPEN',supplierConfiguration:[{provider:'gelato',variant:'paper',configuration:{}}],
    }])])
  const {data:purchase}=await one(`select fulfill_fine_art_checkout($1,'cs_test_aftercare',null,'test@example.test',
    'Buyer',null,'{"country":"MX"}',400,'MXN',40000,null,$2) data`,
    [checkout,JSON.stringify({[variant]:{quantity:1,subtotal:40000,currency:'mxn'}})])
  const paid=await one('select id,print_variant_id from order_items where order_id=$1',[purchase.orderId])
  assert.equal(paid.print_variant_id,null)
  const {id:studioJob}=await one('select prepare_catalog_fulfillment($1,$2,$3) id',[actor,paid.id,mapping])
  assert.equal((await one('select snapshot from catalog_fulfillment_jobs where id=$1',[studioJob])).snapshot.variantId,variant)

})

test('price approval blocks overlapping active prices in the same book', async () => {
  const { id: variant } = await one("select id from product_variants where sku='NEW-A3'")
  const { id: book } = await one("select id from price_books where code='mx-mxn'")
  await assert.rejects(one('select activate_catalog_price_book($1,$2)', [actor, book]), /price_book_has_no_approved_entries/)
  const insert = amount => one('insert into price_book_entries(price_book_id,product_variant_id,amount_minor) values($1,$2,$3) returning id',
    [book, variant, amount])
  const first = await insert(1200)
  const overlap = await insert(1300)
  await one('select approve_catalog_price($1,$2)', [actor, first.id])
  await assert.rejects(one('select approve_catalog_price($1,$2)', [actor, overlap.id]), /overlapping_price_entry/)
  await one('select activate_catalog_price_book($1,$2)', [actor, book])
  assert.equal((await one('select status from price_books where id=$1', [book])).status, 'active')
})

test('wall art saves several drafts atomically with mockups and market prices', async () => {
  await db.query('update artworks set primary_image_url=$2 where id=$1', [art,'/mar.webp'])
  const { id: book } = await one("select id from price_books where code='mx-mxn'")
  const { id: session } = await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"workflow":"wall_art"}') returning id`, [art, actor])
  const candidates = []
  for (const uid of ['poster-a3', 'poster-a4', 'canvas-a3']) {
    await db.query("insert into provider_catalog_products(provider_code,external_id,title) values('gelato',$1,$1)", [uid])
    await db.query(`insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification)
      values('gelato',$1,$1,$1,'{"widthMm":297,"heightMm":420}')`, [uid])
    candidates.push((await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id)
      values($1,'gelato',$2,$2) returning id`, [session, uid])).id)
  }
  const variant = (candidateId, prices = []) => ({ candidateId, fit: 'contain', scenes: ['wall','gallery'],
    primaryScene: 'wall', prices })
  const products = [
    { titleEs:'Mar · Póster', family:'fine_art_print', variants:[{...variant(candidates[0],[{bookId:book,amountMinor:2000}]),borderMm:15},variant(candidates[1])] },
    { titleEs:'Mar · Lienzo', family:'canvas', variants:[variant(candidates[2])] },
  ]
  const save = (payload, user = actor) => one('select save_wall_art_studio($1,$2,$3) ids', [user, session, JSON.stringify(payload)])
  await assert.rejects(save(products, art), /wall_art_session_invalid/)
  await assert.rejects(save([products[0], {...products[1], variants:[variant(art)]}]), /wall_art_candidate_invalid/)
  assert.equal((await one('select count(*)::int n from wall_art_mockups')).n, 0)
  const { ids } = await save(products)
  assert.equal(ids.length, 2)
  assert.deepEqual((await save(products)).ids, ids)
  const { rows } = await db.query(`select p.status,v.fulfillment_type,m.enabled,a.primary_scene,a.source_url,a.border_mm
    from products p join product_variants v on v.product_id=p.id join provider_product_mappings m on m.product_variant_id=v.id
    join wall_art_mockups a on a.variant_id=v.id where p.id=any($1::uuid[])`, [ids])
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map(row=>row.border_mm).sort((a,b)=>a-b),[0,0,15])
  assert.ok(rows.every(row => row.status === 'draft' && row.fulfillment_type === 'provider'
    && row.enabled === false && row.primary_scene === 'wall' && row.source_url === '/mar.webp'))
  assert.equal((await one(`select count(*)::int n from price_book_entries e join product_variants v on v.id=e.product_variant_id
    where e.status='draft' and e.amount_minor=2000 and v.product_id=any($1::uuid[])`, [ids])).n, 1)
})

test('commerce gates publication and freezes an independent paid order without a certificate or supplier job', async () => {
  const { id: product } = await one("insert into products(sku,family_code,title_es,title_en,description_es,description_en) values ('C-P','canvas','Tela','Canvas','Edición bajo pedido','Made to order') returning id")
  await one("insert into artwork_products(artwork_id,product_id,relationship_type,is_primary) values($1,$2,'derived',true)",[art,product])
  const { id: variant } = await one("insert into product_variants(product_id,sku,fulfillment_type,inventory_policy,allowed_countries) values($1,'C-V','manual','made_to_order',array['MX']) returning id",[product])
  await one('select review_catalog_product($1,$2)',[actor,product])
  await one("select transition_fine_art_product($1,$2,'approve')",[actor,product])
  await assert.rejects(one("select transition_fine_art_product($1,$2,'publish',$3)",[actor,product,variant]),/publication_requirements_missing/)
  const { id: asset } = await one(`insert into art_assets(artwork_id,asset_type,visibility,storage_bucket,storage_path)
    values($1,'production_derivative','private','print-masters','commercial-ready.jpg') returning id`,[art])
  await one("insert into product_variant_assets(variant_id,asset_id,role) values($1,$2,'production')",[variant,asset])
  await one("insert into product_variant_attribute_values(variant_id,attribute_code,text_value) values($1,'size','A3')",[variant])
  await one("select add_fine_art_commercial_image($1,$2,'https://example.test/render.webp','Tela','Canvas','admin',true)",[actor,variant])
  const entry = await one(`insert into price_book_entries(price_book_id,product_variant_id,amount_minor)
    select id,$1,20000 from price_books where code='mx-mxn' returning id`,[variant])
  await one("select approve_catalog_price($1,$2)",[actor,entry.id])
  await one("select transition_fine_art_product($1,$2,'publish',$3)",[actor,product,variant])
  assert.equal((await one('select id from public_fine_art_variant_ids(array[$1]::uuid[],null)',[art])).id,variant)
  const snapshots = [{ artworkId:art,productId:product,variantId:variant,title:'Tela',sku:'C-V',amountMinor:20000,quantity:1,
    country:'MX',currency:'MXN',priceEntryId:entry.id,attributes:[{code:'size',value:'A3'}] }]
  const { id: checkout } = await one(`insert into fine_art_checkouts(buyer_id,country,currency,lines,stripe_session_id)
    values(null,'MX','MXN',$1,'cs_test_catalog') returning id`,[JSON.stringify(snapshots)])
  await one("select transition_fine_art_product($1,$2,'unpublish',$3)",[actor,product,variant])
  assert.equal(await one('select id from public_fine_art_variant_ids(array[$1]::uuid[],null)',[art]),undefined)
  const fulfill = subtotal => one(`select fulfill_fine_art_checkout($1,'cs_test_catalog','pi_test_catalog','test@example.test',
    'Buyer',null,'{"country":"MX"}',200,'MXN',20000,null,$2) data`,[checkout,JSON.stringify({[variant]:{quantity:1,subtotal,currency:'mxn'}})])
  await assert.rejects(fulfill(100),/fine_art_amount_mismatch/)
  const { data: paid } = await fulfill(20000)
  assert.equal((await fulfill(20000)).data.orderId,paid.orderId)
  assert.deepEqual(await one('select buyer_email,buyer_user_id from orders where id=$1',[paid.orderId]),
    {buyer_email:'test@example.test',buyer_user_id:null})
  assert.equal((await one('select commercial_kind from order_items where order_id=$1',[paid.orderId])).commercial_kind,'OPEN_EDITION')
  const short=paid.orderId.slice(0,8)
  assert.equal((await one('select find_order_tracking_reference($1,$2) id',[short,'test@example.test'])).id,paid.orderId)
  assert.equal((await one('select find_order_tracking_reference($1,$2) id',[short,'wrong@example.test'])).id,null)
  assert.equal((await one("select claim_order_print_notification($1,'paid') claimed",[paid.orderId])).claimed,true)
  assert.equal((await one("select claim_order_print_notification($1,'paid') claimed",[paid.orderId])).claimed,false)
  assert.equal((await one("select attempt_count from order_print_notifications where order_id=$1 and event_key='paid'",[paid.orderId])).attempt_count,1)
  await one("update order_print_notifications set lease_until=now(),last_error='provider_request_failed' where order_id=$1 and event_key='paid'",[paid.orderId])
  assert.equal((await one("select claim_order_print_notification($1,'paid') claimed",[paid.orderId])).claimed,true)
  assert.equal((await one("select attempt_count from order_print_notifications where order_id=$1 and event_key='paid'",[paid.orderId])).attempt_count,2)
  await one("update order_print_notifications set sent_at=now(),lease_until=now(),provider_message_id='fixture-id' where order_id=$1 and event_key='paid'",[paid.orderId])
  assert.equal((await one("select claim_order_print_notification($1,'paid') claimed",[paid.orderId])).claimed,false)

  await assert.rejects(one("update order_items set commercial_kind='ORIGINAL' where order_id=$1",[paid.orderId]),/immutable_order_item_kind/)
  const line = await one('select * from order_items where order_id=$1',[paid.orderId])
  assert.equal(line.claim_token_snapshot,null)
  assert.equal(line.physical_edition_unit_id,null)
  assert.deepEqual(line.catalog_configuration_snapshot,snapshots[0])
  assert.equal((await one('select count(*)::int n from catalog_fulfillment_jobs where order_id=$1',[paid.orderId])).n,0)
  await assert.rejects(one("update order_items set catalog_configuration_snapshot='{}' where id=$1",[line.id]),/immutable_fine_art_snapshot/)
})

test('unified studio retains two Prodigi configurations as variants of one product and pins supplier options', async () => {
  const { id: session } = await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"providers":["prodigi"],"countries":["MX"]}') returning id`, [art,actor])
  await db.exec(`
    insert into provider_catalog_products(provider_code,external_id,title) values('prodigi','frame-parent','Framed Art');
    insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification)
      values('prodigi','frame-parent','art-a3','A3-FRAME','{"widthMm":297,"heightMm":420}');
  `)
  const { id: candidate } = await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id)
    values($1,'prodigi','frame-parent','art-a3') returning id`,[session])
  const variants = ['black','natural'].map(color=>({candidateId:candidate,configuration:{framecolour:color},
    attributes:{size:'A3',frame_color:color},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}))
  const { ids } = await one('select save_wall_art_studio($1,$2,$3) ids',[actor,session,JSON.stringify([
    { titleEs:'Obra enmarcada',family:'framed_print',variants },
  ])])
  assert.equal(ids.length,1)
  const { rows } = await db.query(`select m.provider_code,m.external_variant_id,m.external_configuration,m.enabled
    from provider_product_mappings m join product_variants v on v.id=m.product_variant_id
    where v.product_id=$1 order by m.external_configuration->>'framecolour'`,ids)
  assert.deepEqual(rows,variants.map(variant=>({provider_code:'prodigi',external_variant_id:'art-a3',
    external_configuration:variant.configuration,enabled:false})))
})

const rpcDb={async rpc(name,params) {
  try {
    const keys=Object.keys(params)
    const values=Object.values(params).map(value=>value && typeof value==='object' ? JSON.stringify(value) : value)
    if(name==='fine_art_studio_default_mockups')return {data:(await db.query('select * from fine_art_studio_default_mockups($1)',['{'+params._variants.join(',')+'}'])).rows}
    if(name==='studio_print_master_resolution') return {data:(await db.query('select * from studio_print_master_resolution($1)',values)).rows}
    return {data:(await one(`select ${name}(${keys.map((key,i)=>`${key}=>$${i+1}`).join(',')}) as result`,values)).result}
  } catch(error) {return {error}}
}}
const syncProduct=(size,extra={})=>{
  const uid=`poster_product_pf_${size}_pt_cotton_ct_matte`
  return {externalId:uid,title:'Cotton poster',category:'posters',supportedCountries:['MX'],
    variants:[{externalVariantId:uid,sku:uid,attributes:{PaperType:'cotton'},...extra}]}
}
const rpc=async(name,params)=>{const {data,error}=await rpcDb.rpc(name,params);if(error)throw error;return data}
const startSync=provider=>rpc('start_supplier_catalog_sync',{_provider:provider,_retry:false})

test('persistent Gelato sync resumes across new worker instances and activates only after all pages',async()=>{
  const calls=[]
  const revision=await startSync('gelato')
  assert.equal(await startSync('gelato'),revision)
  const adapter=()=>({categories:async()=>[{id:'posters',title:'Posters'}],search:async({offset})=>{
    calls.push(offset)
    return {items:[syncProduct(offset ? '50x70-cm' : '30x40-cm')],nextOffset:offset ? null : 25}
  }})
  await advanceSupplierSync(rpcDb,'gelato',adapter)
  await advanceSupplierSync(rpcDb,'gelato',adapter)
  assert.equal((await one("select active_revision from supplier_catalog_state where provider_code='gelato'")).active_revision,null)
  assert.equal((await one('select checkpoint from supplier_catalog_runs where id=$1',[revision])).checkpoint.offset,25)
  const completed=await advanceSupplierSync(rpcDb,'gelato',adapter)
  assert.equal(completed.complete,true)
  assert.deepEqual(calls,[0,25])
  const state=await one("select * from supplier_catalog_state where provider_code='gelato'")
  assert.equal(state.active_revision,revision)
  const result=await rpc('browse_supplier_catalog',{_provider:'gelato',_country:'MX',_query:'cotton',_limit:12})
  assert.equal(result.total,1)
  assert.equal(result.groups[0].variant_count,2)
  assert.deepEqual(result.groups[0].metadata.sizes.sort(),['30x40-cm','50x70-cm'])
  assert.equal((await rpc('browse_supplier_catalog',{_provider:'gelato',_country:'US'})).total,0)
  assert.equal((await rpc('browse_supplier_catalog',{_provider:'gelato',_query:'%'})).total,0)
  assert.equal((await rpc('browse_supplier_catalog',{_provider:'gelato',_offset:12})).groups.length,0)
})

test('leases fence expired workers and a failed/empty sync keeps the last complete revision',async()=>{
  const previous=(await one("select active_revision from supplier_catalog_state where provider_code='gelato'")).active_revision
  const revision=await startSync('gelato')
  const token='20000000-0000-4000-8000-000000000001'
  assert.ok(await rpc('claim_supplier_catalog_batch',{_provider:'gelato',_token:token}))
  assert.equal(await rpc('claim_supplier_catalog_batch',{_provider:'gelato',_token:actor}),null)
  await assert.rejects(rpc('commit_supplier_catalog_batch',{_run:revision,_token:actor,_checkpoint:{},_entries:[]}),/lease_lost/)
  await one("update supplier_catalog_runs set lease_until=now()-interval '1 second' where id=$1",[revision])
  assert.ok(await rpc('claim_supplier_catalog_batch',{_provider:'gelato',_token:actor}))
  await assert.rejects(rpc('commit_supplier_catalog_batch',{_run:revision,_token:token,_checkpoint:{},_entries:[]}),/lease_lost/)
  await assert.rejects(rpc('commit_supplier_catalog_batch',{_run:revision,_token:actor,_checkpoint:{},_entries:[],_complete:true}),/supplier_catalog_empty/)
  await rpc('fail_supplier_catalog_batch',{_run:revision,_token:actor,_error:'invalid_provider_response',_delay:5,_terminal:true})
  assert.equal((await one('select status from supplier_catalog_runs where id=$1',[revision])).status,'failed')
  assert.equal((await one("select active_revision from supplier_catalog_state where provider_code='gelato'")).active_revision,previous)
  assert.equal(await rpc('start_supplier_catalog_sync',{_provider:'gelato',_retry:true}),revision)
  await advanceSupplierSync(rpcDb,'gelato',()=>{throw Object.assign(new Error(),{code:'provider_not_configured'})})
})

test('full replacement detects changes and removals without deleting supplier mappings or JBU prices',async()=>{
  const revision=await startSync('gelato')
  const before=await one('select count(*) as n from price_book_entries')
  const adapter=()=>({categories:async()=>[{id:'posters',title:'Posters'}],search:async()=>({items:[syncProduct('30x40-cm',{widthMm:301})],nextOffset:null})})
  await advanceSupplierSync(rpcDb,'gelato',adapter)
  await advanceSupplierSync(rpcDb,'gelato',adapter)
  const run=await one('select * from supplier_catalog_runs where id=$1',[revision])
  assert.equal(run.status,'complete')
  assert.deepEqual(run.stats,{groups:1,variants:1,added:0,updated:1,removed:1})
  assert.equal((await one("select catalog_status from provider_catalog_variants where external_id like '%50x70-cm%'" )).catalog_status,'unavailable')
  assert.equal((await one('select count(*) as n from price_book_entries')).n,before.n)
})

test('Prodigi sync persists parent and variant pagination, exact combinations and original SKU',async()=>{
  const revision=await startSync('prodigi')
  const searched=[];const inspected=[]
  const adapter=()=>({search:async({offset})=>{searched.push(offset);return {items:[{externalId:offset ? 'canvas-two' : 'canvas-one',title:'Canvas'}],total:offset ? 26 : 26,nextOffset:offset ? null : 25}},
    product:async(id,{offset})=>{inspected.push([id,offset]);return {externalId:id,title:'Canvas',category:'wall-art',total:id==='canvas-one' ? 26 : 1,
      variants:[{externalVariantId:id+'-'+offset,sku:'REAL-'+id+'-'+offset,attributes:{Material:'cotton'},
        combinations:[{attributes:{framecolour:'black',glaze:'clear'}}],options:{framecolour:['black'],glaze:['clear']}}],
      nextOffset:id==='canvas-one' && offset===0 ? 25 : null}}
  })
  for(let i=0;i<8;i++) {
    const result=await advanceSupplierSync(rpcDb,'prodigi',adapter)
    if(result.complete)break
    assert.equal(result.error,undefined)
  }
  assert.deepEqual(searched,[0,25])
  assert.deepEqual(inspected,[['canvas-one',0],['canvas-one',25],['canvas-two',0]])
  assert.equal((await one('select status from supplier_catalog_runs where id=$1',[revision])).status,'complete')
  const entries=(await db.query('select * from supplier_catalog_entries where revision=$1',[revision])).rows
  assert.equal(entries.length,3)
  assert.equal(entries[0].variant.sku.startsWith('REAL-'),true)
  assert.deepEqual(entries[0].variant.combinations,[{attributes:{framecolour:'black',glaze:'clear'}}])
})

test('supplier index and worker RPCs deny anonymous and authenticated direct access',async()=>{
  for(const role of ['anon','authenticated']) {
    for(const sql of ["select * from supplier_catalog_entries", "select * from provider_metadata_cache", "select start_supplier_catalog_sync('gelato')", "select browse_supplier_catalog()"]){
      await assert.rejects(db.exec(`set role ${role}; ${sql}`),/permission denied/)
      await db.exec('reset role')
    }
  }
  await db.exec("set role service_role; select browse_supplier_catalog(); reset role")
})

test('rate-limited batches persist Retry-After, retain the checkpoint and stop after five failed attempts',async()=>{
  const previous=(await one("select active_revision from supplier_catalog_state where provider_code='gelato'")).active_revision
  const revision=await startSync('gelato')
  await advanceSupplierSync(rpcDb,'gelato',()=>({categories:async()=>[{id:'posters',title:'Posters'}]}))
  const checkpoint=(await one('select checkpoint from supplier_catalog_runs where id=$1',[revision])).checkpoint
  const limited=()=>({search:async()=>{throw Object.assign(new Error(),{code:'provider_rate_limited',retryAfter:'120'})}})
  for(let i=0;i<5;i++) {
    await advanceSupplierSync(rpcDb,'gelato',limited)
    const run=await one('select * from supplier_catalog_runs where id=$1',[revision])
    assert.equal(run.status,i===4 ? 'failed' : 'retry')
    assert.equal(run.attempts,i+1)
    assert.deepEqual(run.checkpoint,checkpoint)
    assert.ok(Date.parse(run.next_attempt_at)-Date.now()>110000)
    await one('update supplier_catalog_runs set next_attempt_at=now() where id=$1',[revision])
  }
  assert.equal((await one("select active_revision from supplier_catalog_state where provider_code='gelato'")).active_revision,previous)
  assert.equal(await rpc('start_supplier_catalog_sync',{_provider:'gelato',_retry:true}),revision)
  const result=await advanceSupplierSync(rpcDb,'gelato',()=>({search:async()=>({items:[syncProduct('30x40-cm')],nextOffset:null})}))
  assert.equal(result.complete,true)
  assert.equal((await one('select pages from supplier_catalog_runs where id=$1',[revision])).pages,2)
})

test('saving a pinned candidate uses selected dimensions after the canonical supplier record changes',async()=>{
  const source=syncProduct('30x40-cm')
  const variant=normalizeSupplierEntries('gelato',source)[0].variant
  const {id:session}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"providers":["gelato"],"countries":["MX"]}') returning id`,[art,actor])
  const {id:candidate}=await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
    values($1,'gelato',$2,$2,$3) returning id`,[session,source.externalId,JSON.stringify({variant})])
  await one(`update provider_catalog_variants set specification=jsonb_set(specification,'{widthMm}','999') where provider_code='gelato' and external_id=$1`,[source.externalId])
  const {saved}=await one('select save_wall_art_studio($1,$2,$3) saved',[actor,session,JSON.stringify([{family:'fine_art_print',titleEs:'Pinned',
    variants:[{candidateId:candidate,attributes:{size:'30x40-cm'},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}]}])])
  const mockup=await one('select m.width_mm from wall_art_mockups m join product_variants v on v.id=m.variant_id where v.product_id=$1',[saved[0]])
  assert.equal(Number(mockup.width_mm),300)
})

test('scheduled worker is opt-in, starts only one due revision and advances it after the browser closes',async()=>{
  const dbWithStates={...rpcDb,from:()=>({select:()=>({order:async()=>({data:(await db.query('select * from supplier_catalog_state order by provider_code')).rows})})})}
  const before=Number((await one('select count(*) n from supplier_catalog_runs')).n)
  const adapter=name=>{
    assert.equal(name,'gelato')
    return {categories:async()=>[{id:'posters',title:'Posters'}],search:async()=>({items:[syncProduct('30x40-cm')],nextOffset:null})}
  }
  await scheduledSupplierSync(dbWithStates,adapter)
  assert.equal(Number((await one('select count(*) n from supplier_catalog_runs')).n),before)
  await one("update supplier_catalog_state set schedule_enabled=true,next_refresh_at=now()-interval '1 hour' where provider_code='gelato'")
  await scheduledSupplierSync(dbWithStates,adapter)
  assert.equal(Number((await one('select count(*) n from supplier_catalog_runs')).n),before+1)
  assert.ok(Date.parse((await one("select next_refresh_at from supplier_catalog_state where provider_code='gelato'")).next_refresh_at)>Date.now())
  await scheduledSupplierSync(dbWithStates,adapter)
  assert.equal(Number((await one('select count(*) n from supplier_catalog_runs')).n),before+1)
  const run=await one("select * from supplier_catalog_runs where provider_code='gelato' order by created_at desc limit 1")
  assert.equal(run.status,'complete')
})

test('catalog image approval is exact-provider, exact-source-URL scoped and revocable',async()=>{
  const active=(await one("select active_revision from supplier_catalog_state where provider_code='gelato'")).active_revision
  const url='https://supplier.example/licensed-photo.jpg'
  await one(`update supplier_catalog_groups set metadata=jsonb_set(metadata,'{images}',$2) where revision=$1`,[active,JSON.stringify([{url,permission:'unverified'}])])
  assert.equal((await rpc('browse_supplier_catalog',{_provider:'gelato'})).groups[0].metadata.image,null)
  await one(`insert into supplier_catalog_image_permissions(provider_code,image_url,permission_reference,verified_by) values('prodigi',$1,'Supplier grant',$2)`,[url,actor])
  assert.equal((await rpc('browse_supplier_catalog',{_provider:'gelato'})).groups[0].metadata.image,null)
  await one(`insert into supplier_catalog_image_permissions(provider_code,image_url,permission_reference,verified_by) values('gelato',$1,'Written supplier grant',$2)`,[url,actor])
  assert.equal((await rpc('browse_supplier_catalog',{_provider:'gelato'})).groups[0].metadata.image.permission_reference,'Written supplier grant')
  await one("update supplier_catalog_image_permissions set enabled=false where provider_code='gelato'")
  assert.equal((await rpc('browse_supplier_catalog',{_provider:'gelato'})).groups[0].metadata.image,null)
})

// Small PostgREST-shaped adapter to exercise the real service against the migrated SQL database.
function nativeServiceDatabase() {
  const allowed=new Set(['artwork_prints','provider_metadata_cache','product_discovery_sessions','provider_catalog_products','provider_catalog_variants','product_discovery_candidates','product_catalog_audit','art_assets','price_books','price_book_entries','products','product_variants','artwork_products','print_asset_generations','product_attributes','product_media','product_discovery_selections','wall_art_studio_saves','artworks'])
  return {...rpcDb,from(table){
    assert.ok(allowed.has(table),table)
    let columns='*',filters=[],contains=[],notFilters=[],write=null,mode=null,options={},single=false,start=0,end=Infinity
    const query={not(key,operator,value){notFilters.push([key,operator,value]);return query},select(value='*'){columns=value;return query},eq(key,value){filters.push([key,[value]]);return query},in(key,values){filters.push([key,values]);return query},contains(key,value){contains.push([key,value]);return query},order(){return query},limit(){return query},range(from,to){start=from;end=to+1;return query},
      upsert(value,opts={}){write=value;mode='upsert';options=opts;return query},insert(value){write=value;mode='insert';return query},
      maybeSingle(){single=true;return query},single(){single=true;return query},
      async then(resolve,reject){try {
        let rows
        if(write) {
          const entries=Object.entries(write)
          const keys=entries.map(([key])=>key)
          const values=entries.map(([,value])=>value && typeof value==='object' ? JSON.stringify(value) : value)
          let conflict=''
          if(mode==='upsert') {
            const pk=options.onConflict || ({provider_metadata_cache:'provider_code,cache_key',provider_catalog_products:'provider_code,external_id',provider_catalog_variants:'provider_code,external_id,external_variant_id'})[table]
            conflict=options.ignoreDuplicates ? ` on conflict(${pk}) do nothing` : ` on conflict(${pk}) do update set ${keys.map(key=>`${key}=excluded.${key}`).join(',')}`
          }
          rows=(await db.query(`insert into ${table}(${keys.join(',')}) values(${keys.map((_,i)=>'$'+(i+1)).join(',')})${conflict} returning *`,values)).rows
        } else {
          const values=[]
          const clauses=filters.map(([key,entries])=>{const slots=entries.map(value=>{values.push(value);return '$'+values.length});return `${key} in (${slots.join(',')})`})
          for(const [key,value] of contains){values.push(value);clauses.push(`${key} @> $${values.length}::uuid[]`)}
          for(const [key,operator,value] of notFilters){assert.equal(operator,'is');assert.equal(value,null);clauses.push(key+' is not null')}
          const where=clauses.join(' and ')
          rows=(await db.query(`select * from ${table}${where ? ' where '+where : ''}`,values)).rows
          if(table==='product_variants' && columns.includes('source:artwork_prints'))for(const row of rows)
            row.source=await one('select is_active from artwork_prints where id=$1',[row.artwork_print_id])
          if(table==='product_variants' && columns.includes('wall_art_mockups'))for(const row of rows) {
            row.product_variant_attribute_values=(await db.query('select * from product_variant_attribute_values where variant_id=$1',[row.id])).rows
            row.provider_product_mappings=(await db.query('select * from provider_product_mappings where product_variant_id=$1',[row.id])).rows
            row.price_book_entries=(await db.query('select * from price_book_entries where product_variant_id=$1',[row.id])).rows
            row.wall_art_mockups=await one('select * from wall_art_mockups where variant_id=$1',[row.id])
            row.product_variant_assets=(await db.query('select * from product_variant_assets where variant_id=$1',[row.id])).rows
          }
          if(table==='artwork_products')for(const row of rows)row.artworks=await one('select * from artworks where id=$1',[row.artwork_id])
          if(table==='product_attributes')for(const row of rows) {
            row.product_family_attributes=(await db.query('select * from product_family_attributes where attribute_code=$1',[row.code])).rows
            row.product_attribute_values=[]
          }
          if(table==='product_discovery_selections')for(const row of rows)row.product_discovery_candidates=await one('select * from product_discovery_candidates where id=$1',[row.candidate_id])
          if(table==='wall_art_studio_saves')for(const row of rows)row.product_discovery_sessions=await one('select * from product_discovery_sessions where id=$1',[row.session_id])
          if(table==='product_discovery_candidates' && columns.includes('product_discovery_selections'))for(const row of rows)row.product_discovery_selections=(await db.query('select * from product_discovery_selections where candidate_id=$1',[row.id])).rows
          if(table==='product_discovery_candidates' && columns.includes('provider_catalog_variants')) {
            for(const row of rows)row.provider_catalog_variants=await one(`select v.specification,jsonb_build_object('title',p.title,'category',p.category) provider_catalog_products
              from provider_catalog_variants v join provider_catalog_products p using(provider_code,external_id)
              where v.provider_code=$1 and v.external_id=$2 and v.external_variant_id=$3`,[row.provider_code,row.external_id,row.external_variant_id])
          }
        }
        return resolve({data:single ? rows[0] || null : rows.slice(start,end)})
      }catch(error){return reject ? reject(error) : resolve({error})}}
    }
    return query
  }}
}

test('provider-native exploration requires no active revision, creates no products, and saves only the explicitly selected SKU through the existing commerce RPC',async()=>{
  await upgradeDiscoveryFixture()
  const {catalogService}=await import('./service.js')
  const {gelatoAdapter}=await import('./providers.js')
  const {nativeGelatoFetch,nativeProducts}=await import('../../tests/fixtures/nativeProviderCatalog.js')
  const service=catalogService(nativeServiceDatabase(),actor,()=>gelatoAdapter('fixture-key',nativeGelatoFetch()))
  const {id:session}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[art,actor])
  const counts=()=>one('select (select count(*) from products) products,(select count(*) from provider_catalog_variants) supplier_variants,(select count(*) from supplier_catalog_runs) runs')
  const before=await counts()
  await service.nativeDiscover({provider:'gelato'})
  const input={provider:'gelato',catalogId:'framed-posters',presentationId:'jbu:framed_print:framed-posters',country:'MX',selection:{PaperFormat:'A2',FrameColor:'black'}}
  await service.nativeConfigure(input)
  assert.deepEqual(await counts(),before)
  const candidate=await service.addNativeCandidate({...input,sessionId:session,externalId:nativeProducts[0].productUid,variantId:nativeProducts[0].productUid})
  assert.equal(candidate.catalog_snapshot.mode,'native_v1')
  assert.equal(candidate.catalog_snapshot.presentation.id,input.presentationId)
  assert.equal(candidate.catalog_snapshot.presentation.version,1)
  assert.equal((await counts()).products,before.products)
  assert.equal(Number((await counts()).supplier_variants),Number(before.supplier_variants)+1)
  const saved=await service.saveWallArtDrafts({sessionId:session,products:[{group:'framed_print',titleEs:'Urban Totem · marco',
    variants:[{candidateId:candidate.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}]}]})
  const product=await one('select * from products where id=$1',[saved[0]])
  assert.equal(product.status,'draft')
  const mapping=await one('select m.* from provider_product_mappings m join product_variants v on v.id=m.product_variant_id where v.product_id=$1',[saved[0]])
  assert.equal(mapping.external_variant_id,nativeProducts[0].productUid)
  assert.equal(mapping.enabled,false)
  assert.equal((await counts()).runs,before.runs)
  const {id:secondSession}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria) values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[art,actor])
  await one("update provider_catalog_variants set specification='{\"historical\":true}' where provider_code='gelato' and external_id=$1",[nativeProducts[0].productUid])
  const pinned=await service.addNativeCandidate({...input,sessionId:secondSession,externalId:nativeProducts[0].productUid,variantId:nativeProducts[0].productUid})
  assert.equal(pinned.catalog_snapshot.variant.widthMm,420)
  assert.deepEqual((await one("select specification from provider_catalog_variants where provider_code='gelato' and external_id=$1",[nativeProducts[0].productUid])).specification,{historical:true})
  const {id:gbBook}=await one("insert into price_books(code,name,country,currency) values('native-gb','GB','GB','GBP') returning id")
  await assert.rejects(service.saveWallArtDrafts({sessionId:secondSession,products:[{group:'framed_print',titleEs:'Market test',variants:[{candidateId:pinned.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[{bookId:gbBook,amountMinor:2000}]}]}]}),{code:'provider_variant_unavailable'})
  assert.equal((await one('select width_mm from wall_art_mockups m join product_variants v on v.id=m.variant_id where v.product_id=$1',[saved[0]])).width_mm,'420')
  await assert.rejects(service.addNativeCandidate({...input,country:'US',sessionId:session,externalId:nativeProducts[0].productUid,variantId:nativeProducts[0].productUid}),{code:'provider_not_in_session'})
})

test('Industrial Pulse contract simulation saves a verified commercial poster, rejects observed cards, preserves exact mapping and paper metadata',async()=>{
  const {catalogService}=await import('./service.js')
  const {gelatoAdapter}=await import('./providers.js')
  const {observedPostersFetch,observedPostersResponse,simulatedPosters}=await import('../../tests/fixtures/gelatoPostersObserved.js')
  // This test changes supplier fixtures; expire only their shared test catalog-list cache.
  await db.exec("update provider_metadata_cache set expires_at=now()-interval '1 second' where provider_code='gelato' and cache_key='v1:catalogs'")
  const service=catalogService(nativeServiceDatabase(),actor,()=>gelatoAdapter('fixture-key',observedPostersFetch()))
  const {id:sessionId}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria) values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[art,actor])
  const before=await one('select count(*)::int n from products')
  const discovery=await service.nativeDiscover({provider:'gelato',category:'posters',country:'MX'})
  assert.equal((await one('select count(*)::int n from products')).n,before.n)
  const card=discovery.presentations.find(row=>row.id==='jbu:poster:200gsm-uncoated')
  const input={provider:'gelato',catalogId:'posters',presentationId:card.id,country:'MX',selection:{PaperFormat:'A2'}}
  const candidate=await service.addNativeCandidate({...input,sessionId,externalId:simulatedPosters[0].productUid,variantId:simulatedPosters[0].productUid})
  assert.equal(candidate.catalog_snapshot.presentation.materialSummary[0],card.materialSummary[0])
  assert.equal(candidate.catalog_snapshot.groupKey,card.id)
  const bad=observedPostersResponse.candidates[0].externalId
  await assert.rejects(service.addNativeCandidate({...input,sessionId,selection:{},externalId:bad,variantId:bad}),{code:'native_configuration_changed'})
  assert.equal((await one('select count(*)::int n from product_discovery_candidates where session_id=$1',[sessionId])).n,1)
  const saved=await service.saveWallArtDrafts({sessionId,products:[{group:'poster',titleEs:'Industrial Pulse · póster 200 g/m²',variants:[{candidateId:candidate.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}]}]})
  const result=await one('select p.status,m.external_id,m.external_variant_id,m.enabled from products p join product_variants v on v.product_id=p.id join provider_product_mappings m on m.product_variant_id=v.id where p.id=$1',[saved[0]])
  assert.equal(result.status,'draft')
  assert.equal(result.external_id,simulatedPosters[0].productUid)
  assert.equal(result.external_variant_id,simulatedPosters[0].productUid)
  assert.equal(result.enabled,false)
  assert.equal((await one("select a.text_value from product_variant_attribute_values a join product_variants v on v.id=a.variant_id where v.product_id=$1 and a.attribute_code='paper'",[saved[0]])).text_value,'200-gsm-uncoated')

})

test('one artwork-version draft contains exactly three selected configurations, exact mappings and source provenance, and retries create no duplicates',async()=>{
  const {catalogService}=await import('./service.js')
  const {gelatoAdapter}=await import('./providers.js')
  const {matrixProviderFetch,matrixProducts}=await import('../../tests/fixtures/matrixProviderCatalog.js')
  const {id:version}=await one(`insert into artworks(id,title,sku,status,allows_prints,primary_image_url,version_parent_id,version_kind,is_historical_version)
    values(gen_random_uuid(),'Industrial Pulse version fixture','PULSE-V-FIXTURE','AVAILABLE',true,'https://example.test/pulse-version.jpg',$1,'SNAPSHOT',true) returning id`,[art])
  const {id:asset}=await one(`insert into art_assets(artwork_id,asset_type,visibility,storage_bucket,storage_path,width_px,height_px) values($1,'production_derivative','private','print-masters','pulse-version-fixture.jpg',3000,6000) returning id`,[version])
  const service=catalogService(nativeServiceDatabase(),actor,()=>gelatoAdapter('fixture-key',matrixProviderFetch()))
  const {id:sessionId}=await service.createSession({artworkId:version,sourceAssetId:asset,workflow:'wall_art',providers:['gelato'],countries:['MX']})
  // The preview chosen at session creation must survive a later primary-photo change.
  await one('update artworks set primary_image_url=$1 where id=$2',['https://example.test/later-photo.jpg',version])
  const input={provider:'gelato',catalogId:'posters',presentationId:'jbu:poster:200gsm-uncoated',country:'MX',selection:{}}
  const candidates=[]
  for(const [index,row] of matrixProducts.entries()) {
    // This fixture deliberately contains portrait and landscape configurations.
    // Enable only the matching presentation instead of treating a portrait print as both.
    if(index===1)await one("update artwork_prints set orientation='landscape' where artwork_id=$1 and size_code='A3'",[version])
    candidates.push(await service.addNativeCandidate({...input,sessionId,offset:index===2?2:0,externalId:row.productUid,variantId:row.productUid}))
  }
  const {id:matrixBook}=await one("insert into price_books(code,name,country,currency) values('matrix-fixture-mx','Matrix Mexico','MX','MXN') returning id")
  const products=[{group:'poster',titleEs:'Industrial Pulse · 200 gsm',variants:candidates.map((row,index)=>({candidateId:row.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:index<2 ? [{bookId:matrixBook,amountMinor:10000+index*5000}] : []}))}]
  await assert.rejects(service.saveWallArtDrafts({sessionId,products:[{...products[0],variants:products[0].variants.slice(0,1)},{...products[0],variants:products[0].variants.slice(1)}]}),{code:'wall_art_selection_invalid'})
  const saved=await service.saveWallArtDrafts({sessionId,products})
  assert.equal(saved.length,1)
  assert.deepEqual(await service.saveWallArtDrafts({sessionId,products}),saved)
  assert.equal((await one('select count(*)::int n from product_variants where product_id=$1',[saved[0]])).n,3)
  assert.equal((await one('select artwork_id from artwork_products where product_id=$1',[saved[0]])).artwork_id,version)
  const detail=await service.productDetails({productId:saved[0]})
  assert.equal(detail.artworks[0].artworks.id,version)
  assert.equal(detail.originals[0].id,art)
  assert.equal(detail.studioSaves[0].product_discovery_sessions.source_asset_id,asset)
  assert.equal(detail.selections.length,3)
  assert.deepEqual(detail.handoffIssues,[])
  assert.equal(detail.variants.every(row=>row.artwork_print_id && row.provider_product_mappings[0].production_asset_id===null && !row.provider_product_mappings[0].enabled),true)
  assert.deepEqual(detail.variants.map(row=>row.provider_product_mappings[0].external_variant_id).sort(),matrixProducts.map(row=>row.productUid).sort())
  assert.equal(detail.variants.every(row=>row.wall_art_mockups.source_url==='https://example.test/pulse-version.jpg'),true)
  assert.equal(detail.product.status,'draft')
  await assert.rejects(service.setVariantAttribute({variantId:detail.variants[0].id,attribute:'size',value:'Unverified override'}),{code:'configured_variant_attribute_locked'})
  assert.ok(detail.variants.every(row=>row.allowed_countries.includes('MX')))
  assert.equal((await one("select count(*)::int n from product_variant_assets a join product_variants v on v.id=a.variant_id where v.product_id=$1 and a.role='production' and a.asset_id=$2",[saved[0],asset])).n,0)
  assert.equal(Object.keys(detail.readiness).length,0)
  assert.deepEqual(detail.variants.flatMap(row=>row.price_book_entries).map(row=>Number(row.amount_minor)).sort((a,b)=>a-b),[10000,15000])
  assert.ok(detail.variants.flatMap(row=>row.price_book_entries).every(row=>row.status==='draft'))
  assert.equal((await one('select status from price_books where id=$1',[matrixBook])).status,'draft')
})

test('final draft creation rechecks selected supplier configuration and writes no products when source attributes changed',async()=>{
  const {catalogService}=await import('./service.js')
  const {gelatoAdapter}=await import('./providers.js')
  const {matrixProviderFetch,matrixProducts}=await import('../../tests/fixtures/matrixProviderCatalog.js')
  let changed=false
  const fetcher=matrixProviderFetch()
  const service=catalogService(nativeServiceDatabase(),actor,()=>gelatoAdapter('fixture-key',async(url,options)=>{
    const response=await fetcher(url,options)
    if(changed && url.includes('/products/') && !options.body) {
      const row=await response.json();return Response.json({...row,attributes:{...row.attributes,PaperType:'170-gsm-coated-silk'}})
    }
    return response
  }))
  const {id:sessionId}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria) values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[art,actor])
  const row=matrixProducts[0]
  const candidate=await service.addNativeCandidate({sessionId,provider:'gelato',catalogId:'posters',presentationId:'jbu:poster:200gsm-uncoated',country:'MX',selection:{},externalId:row.productUid,variantId:row.productUid})
  const before=await one('select count(*)::int n from products')
  changed=true
  await assert.rejects(service.saveWallArtDrafts({sessionId,products:[{group:'poster',titleEs:'Must not create changed stock',variants:[{candidateId:candidate.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}]}]}),{code:'native_configuration_changed'})
  assert.equal((await one('select count(*)::int n from products')).n,before.n)
  assert.equal((await one('select count(*)::int n from wall_art_studio_saves where session_id=$1',[sessionId])).n,0)
})

test('refresh can update only an uncommitted native snapshot, preserves canonical rows and fences stale draft writes',async()=>{
  const {catalogService}=await import('./service.js')
  const {gelatoAdapter}=await import('./providers.js')
  const {matrixProviderFetch,matrixProducts}=await import('../../tests/fixtures/matrixProviderCatalog.js')
  const fetcher=matrixProviderFetch();let changed=false
  const service=catalogService(nativeServiceDatabase(),actor,()=>gelatoAdapter('fixture-key',async(url,options)=>{
    const response=await fetcher(url,options)
    if(changed && url.includes('/products/') && !options.body) {
      const data=await response.json();return Response.json({...data,dimensions:{...data.dimensions,Width:{value:421,measureUnit:'mm'}}})
    }
    return response
  }))
  const {id:sessionId}=await service.createSession({artworkId:art,workflow:'wall_art',providers:['gelato'],countries:['MX']})
  const uid=matrixProducts[0].productUid
  const input={sessionId,provider:'gelato',catalogId:'posters',presentationId:'jbu:poster:200gsm-uncoated',country:'MX',selection:{},externalId:uid,variantId:uid}
  const old=await service.addNativeCandidate(input)
  const canonical=(await one("select specification from provider_catalog_variants where provider_code='gelato' and external_variant_id=$1",[uid])).specification
  changed=true
  const fresh=await service.addNativeCandidate(input)
  assert.equal(fresh.id,old.id)
  assert.equal(fresh.catalog_snapshot.variant.widthMm,421)
  assert.deepEqual((await one("select specification from provider_catalog_variants where provider_code='gelato' and external_variant_id=$1",[uid])).specification,canonical)
  const variants=[{candidateId:old.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[],sourceSnapshot:old.catalog_snapshot}]
  await assert.rejects(rpc('save_wall_art_studio',{_actor:actor,_session:sessionId,_products:[{family:'fine_art_print',titleEs:'Stale must roll back',variants}]}),/candidate_revision_changed/)
  assert.equal((await one('select count(*)::int n from wall_art_studio_saves where session_id=$1',[sessionId])).n,0)
  await service.saveWallArtDrafts({sessionId,products:[{group:'poster',titleEs:'Refreshed source',variants}]})
  await assert.rejects(rpc('refresh_studio_candidate',{_actor:actor,_candidate:fresh.id,_snapshot:old.catalog_snapshot,_compatibility:{}}),/wall_art_session_invalid/)
  await assert.rejects(db.exec(`set role anon; select refresh_studio_candidate('${actor}','${fresh.id}','{}','{}')`),/permission denied/)
  await db.exec('reset role')
})

test('Prodigi reported combinations sharing a source variant become distinct selected JBU variants of one draft',async()=>{
  const {catalogService}=await import('./service.js')
  const {prodigiAdapter}=await import('./providers.js')
  const parent={id:'matrix-framed-parent',name:'Framed art',category:'wall-art/framed-prints',attributes:{framecolour:['black','white'],glaze:['clear'],mountdepth:['deep','shallow']}}
  const variant={id:'PRODIGI-EXACT-FIXTURE',sku:'PRODIGI-EXACT-FIXTURE',dimensions:{width:{mm:420},height:{mm:594}},attributeOptions:parent.attributes,combinations:[{attributes:{framecolour:'black',glaze:'clear',mountdepth:'deep'}},{attributes:{framecolour:'white',glaze:'clear',mountdepth:'shallow'}}]}
  const service=catalogService(nativeServiceDatabase(),actor,()=>prodigiAdapter('fixture-key',async url=>Response.json(url.includes('/variants?') ? {data:[variant],total:1} : {data:parent})))
  const {id:sessionId}=await service.createSession({artworkId:art,workflow:'wall_art',providers:['prodigi'],countries:['MX']})
  const rows=[]
  for(const combo of variant.combinations)rows.push(await service.addNativeCandidate({sessionId,provider:'prodigi',catalogId:parent.id,presentationId:'jbu:framed_print:matrix-framed-parent',country:'MX',externalId:parent.id,variantId:variant.id,selection:{},configuration:combo.attributes}))
  assert.equal(rows[0].id,rows[1].id,'The existing candidate identity is reused; exact option selection identifies configurations')
  const resumed=await service.resumeSession({sessionId})
  assert.equal(resumed.candidates.length,1)
  assert.equal(resumed.session.criteria.matrixSelections.length,2)
  await service.removeStudioSelection({sessionId,candidateId:rows[0].id,configuration:variant.combinations[0].attributes})
  assert.equal((await service.resumeSession({sessionId})).session.criteria.matrixSelections.length,1)
  await service.addNativeCandidate({sessionId,provider:'prodigi',catalogId:parent.id,presentationId:'jbu:framed_print:matrix-framed-parent',country:'MX',externalId:parent.id,variantId:variant.id,selection:{},configuration:variant.combinations[0].attributes})
  assert.equal((await service.resumeSession({sessionId})).session.criteria.matrixSelections.length,2)
  const saved=await service.saveWallArtDrafts({sessionId,products:[{group:'framed_print',titleEs:'Prodigi configurations',variants:rows.map((row,index)=>({candidateId:row.id,configuration:variant.combinations[index].attributes,fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}))}]})
  assert.equal(saved.length,1)
  const mappings=(await db.query('select m.external_variant_id,m.external_configuration from provider_product_mappings m join product_variants v on v.id=m.product_variant_id where v.product_id=$1',[saved[0]])).rows
  assert.equal(mappings.length,2)
  assert.ok(mappings.every(row=>row.external_variant_id===variant.id))
  assert.deepEqual(mappings.map(row=>row.external_configuration.framecolour).sort(),['black','white'])
  const stored=(await db.query(`select av.text_value from product_variant_attribute_values av
    join product_variants v on v.id=av.variant_id where v.product_id=$1 and av.attribute_code='mountdepth' order by av.text_value`,saved)).rows
  assert.deepEqual(stored,[{text_value:'deep'},{text_value:'shallow'}])

})

test('Industrial Pulse historical satin poster publishes one of six variants for Mexico', async () => {
  const { catalogService } = await import('./service.js')
  const { id: version } = await one(`insert into artworks(id,title,sku,status,allows_prints,primary_image_url,version_parent_id,version_kind,is_historical_version)
    values(gen_random_uuid(),'Industrial Pulse · versión anterior','PULSE-HIST-TEST','AVAILABLE',true,'/pulse-historical.webp',$1,'SNAPSHOT',true) returning id`,[art])
  const { id: session } = await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"workflow":"wall_art","countries":["MX"],"providers":["gelato"]}') returning id`,[version,actor])
  const variants = []
  for (const [size,width,height] of [['A2',420,594],['A1',594,841],['A3',297,420],['A4',210,297],['A5',148,210],['A6',105,148]]) {
    const sku = 'pulse-test-200gsm-satin-'+size
    const spec = { sku, widthMm:width, heightMm:height }
    await one("insert into provider_catalog_products(provider_code,external_id,title) values('gelato',$1,'200 g/m² coated silk')",[sku])
    await one(`insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification)
      values('gelato',$1,$1,$1,$2)`,[sku,JSON.stringify(spec)])
    const { id: candidateId } = await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
      values($1,'gelato',$2,$2,$3) returning id`,[session,sku,JSON.stringify({variant:spec})])
    variants.push({candidateId,attributes:{size,finish:'Satin'},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]})
  }
  const register = async (artwork, size, path, width, height) => {
    const row = await one('select id from artwork_prints where artwork_id=$1 and size_code=$2 and is_active order by id limit 1',[artwork,size])
    await one('update print_asset_generations set is_current=false where print_id=$1',[row.id])
    await one(`insert into print_asset_generations(revision_id,production_file_path,artwork_id,print_id,size,is_current,production_status,layout,effective_dpi,master_approved_at)
      values(gen_random_uuid(),$1,$2,$3,$4,true,'MASTER_READY',$5,300,now())`,
    [path,artwork,row.id,size,JSON.stringify({paperWidthMm:width,paperHeightMm:height,width:Math.round(width/25.4*300),height:Math.round(height/25.4*300)})])
  }
  await register(art,'A2','current-a2.jpg',420,594)
  await register(version,'A2','historical-a2-landscape.jpg',594,420)

  const { ids:[product] } = await one('select save_wall_art_studio($1,$2,$3) ids',[actor,session,JSON.stringify([{
    family:'fine_art_print',titleEs:'Industrial Pulse · Póster 200 g/m² satinado',titleEn:'Industrial Pulse · 200 gsm silk poster',
    descriptionEs:'Póster satinado',descriptionEn:'Silk poster',variants,
  }])])
  const service = catalogService(nativeServiceDatabase(),actor)
  const detail = await service.productDetails({productId:product})
  const target = detail.variants.find(row=>row.provider_product_mappings[0].external_variant_id==='pulse-test-200gsm-satin-A2')
  const variantId=target.id
  assert.equal(detail.artworks[0].artworks.id,version)
  const problems = await service.publicationStatus({variantId})
  assert.ok(target.product_variant_attribute_values.some(attr=>attr.attribute_code==='finish' && attr.text_value==='Satin'))
  assert.deepEqual(problems,['image','production_asset','provider_mapping','price_mx'])
  await one('select review_catalog_product($1,$2)',[actor,product])
  await service.transitionPublication({productId:product,action:'approve'})

  const previousMigration = await migration('20261213_fine_art_commerce.sql')
  const previousTransition = previousMigration.slice(previousMigration.indexOf('create function public.transition_fine_art_product'),
    previousMigration.indexOf('create function public.add_fine_art_commercial_image'))
  await db.exec(previousTransition.replace('public.transition_fine_art_product','public.previous_studio_transition'))
  await assert.rejects(one("select previous_studio_transition($1,$2,'publish',$3)",[actor,product,variantId]),/publication_ineligible/)
  await db.exec('drop function public.previous_studio_transition(uuid,uuid,text,uuid)')
  await assert.rejects(service.transitionPublication({productId:product,variantId,action:'publish'}), error => {
    assert.equal(error.message,'publication_requirements_missing')
    assert.deepEqual(JSON.parse(error.detail),problems)
    return true
  })

  // A file becomes available after the draft was saved. Only an explicit check links it.
  await register(version,'A2','historical-a2-portrait.jpg',420,594)
  const reopened = await service.productDetails({productId:product})
  assert.equal(reopened.productionAssets[variantId],undefined)
  assert.equal((await one('select production_asset_id from provider_product_mappings where product_variant_id=$1',[variantId])).production_asset_id,null)
  assert.deepEqual(await service.publicationStatus({variantId}),['image','provider_mapping','price_mx'])
  const mapping = await one(`select m.id,m.production_asset_id,a.storage_path
    from provider_product_mappings m join art_assets a on a.id=m.production_asset_id
    where m.product_variant_id=$1`,[variantId])
  assert.equal(mapping.storage_path,'historical-a2-portrait.jpg')
  await one("select enable_catalog_provider_mapping($1,$2,$3,array['MX'])",[actor,mapping.id,mapping.production_asset_id])
  await db.exec("update fulfillment_providers set enabled=true where code='gelato'")
  await one("select add_fine_art_commercial_image($1,$2,'https://example.test/pulse-satin.webp','Póster','Poster','admin',true)",[actor,variantId])
  assert.deepEqual(await service.publicationStatus({variantId}),['price_mx'])
  const entry = await service.addPriceDraft({
    bookId:(await one("select id from price_books where code='mx-mxn'")).id,variantId,amountMinor:20000,
  })
  await one('select approve_catalog_price($1,$2)',[actor,entry.id])
  assert.deepEqual(await service.publicationStatus({variantId}),[])
  await service.transitionPublication({productId:product,variantId,action:'publish'})
  // The SQL source used by /prints returns just this variant for this artwork version.
  assert.deepEqual((await db.query('select id from public_fine_art_variant_ids(array[$1]::uuid[],null)',[version])).rows,[{id:variantId}])
  assert.equal(await one('select id from public_fine_art_variant_ids(array[$1]::uuid[],array[$2]::uuid[])',[art,variantId]),undefined)
  assert.deepEqual((await one('select fine_art_priced_countries($1) countries',[variantId])).countries,['MX'])
  assert.equal((await one("select count(*)::int n from product_variants where product_id=$1 and status='draft'",[product])).n,5)
  assert.equal((await one('select price from artwork_prints where id=$1',[print])).price,'400')
})

test('Studio pins active unpriced A1 and A2 sources across presentations', async () => {
  const { catalogService } = await import('./service.js')
  const { id: artwork } = await one(`insert into artworks(id,title,sku,primary_image_url)
    values(gen_random_uuid(),'La Silla del Cantor','JBU-034','/cantor.webp') returning id`)
  const save = async (size, suffix, widthMm, heightMm, printAreas = [], borderMm = 0, sourceAsset = null) => {
    const { id: session } = await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria,source_asset_id)
      values($1,$2,'{"workflow":"wall_art","countries":["MX"],"providers":["gelato"]}',$3) returning id`, [artwork,actor,sourceAsset])
    const sku = 'cantor-' + size + '-' + suffix
    await one("insert into provider_catalog_products(provider_code,external_id,title) values('gelato',$1,$1)", [sku])
    await one(`insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification)
      values('gelato',$1,$1,$1,$2)`, [sku,JSON.stringify({widthMm,heightMm,printAreas})])
    const { id: candidateId } = await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id)
      values($1,'gelato',$2,$2) returning id`, [session,sku])
    const { ids:[productId] } = await one('select save_wall_art_studio($1,$2,$3) ids', [actor,session,JSON.stringify([{
      family:'fine_art_print',titleEs:sku,titleEn:sku,descriptionEs:sku,descriptionEn:sku,
      variants:[{candidateId,attributes:{size},fit:'contain',borderMm,scenes:['gallery'],primaryScene:'gallery',prices:[]}],
    }])])
    return { productId, ...(await one(`select m.id, m.product_variant_id variant_id, m.production_asset_id
      from provider_product_mappings m join product_variants v on m.product_variant_id=v.id where v.product_id=$1`, [productId])) }
  }
  const register = async (printId, size, width, height, path) => one(`insert into print_asset_generations
    (revision_id,production_file_path,artwork_id,print_id,size,is_current,production_status,layout,effective_dpi,master_approved_at)
    values(gen_random_uuid(),$1,$2,$3,$4,true,case when $1::text is null then 'PREVIEW_ONLY' else 'MASTER_READY' end,
      $5,250,case when $1::text is not null then now() end) returning revision_id`, [path,artwork,printId,size,JSON.stringify({
    width:width*10,height:height*10,paperWidthMm:width,paperHeightMm:height,
    marginsMm:{top:46.8,right:20.05,bottom:46.8,left:20.05},
  })])
  const before = (await db.query('select * from artwork_prints where artwork_id=$1 order by size',[artwork])).rows
  for (const [size,width,height] of [['A1',594,841],['A2',420,594]]) {
    const row = await one('select * from artwork_prints where artwork_id=$1 and size_code=$2 and is_active order by id limit 1',[artwork,size])
    const master = await register(row.id,size,width,height,size+'.jpg')
    if (size==='A2') await one(`update print_asset_generations set master_approved_at=null,
      master_source_ref='{"effectiveDpi":260}' where revision_id=$1`, [master.revision_id])
    const first = await save(size,'first',width,height)
    assert.ok(first.production_asset_id)
    await one("select enable_catalog_provider_mapping($1,$2,$3,array['MX'])", [actor,first.id,first.production_asset_id])
    await one("update artwork_prints set size=size || ' · legacy dimensions' where id=$1", [row.id])
    before.find(saved=>saved.id===row.id).size += ' · legacy dimensions'
    if (size==='A1') {
      await one('update print_asset_generations set is_current=false where revision_id=$1', [master.revision_id])
      await register(row.id,size,width,height,null)
    }
    const next = await save(size,'additional',width,height)
    assert.equal(next.production_asset_id,first.production_asset_id)
    assert.equal((await save(size,'embedded-border',width,height,[],20)).production_asset_id,first.production_asset_id)
    const supplierArea = await save(size,'supplier-area',width,height,[{required:true,widthMm:width+6,heightMm:height+6}])
    assert.equal((await one('select status from studio_print_master_resolution($1)',[supplierArea.variant_id])).status,'supplier_area_geometry')
    const derived = await save(size,'different-border',width,height,[],10)
    assert.equal(derived.production_asset_id,null)
    assert.equal((await one('select status from studio_print_master_resolution($1)',[derived.variant_id])).status,'derived_border')

    const detail = await catalogService(nativeServiceDatabase(),actor).productDetails({productId:next.productId})
    assert.equal(detail.productionAssets[next.variant_id],'linked')
    assert.deepEqual(await one('select production_asset_id, enabled from provider_product_mappings where id=$1',[first.id]),
      { production_asset_id:first.production_asset_id,enabled:true })
    for (const [suffix,w,h,areas] of [['landscape',height,width,[]],['higher-dpi',width,height,[{required:true,recommendedDpi:300}]]]) {
      const incompatible = await save(size,suffix,w,h,areas,0,first.production_asset_id)
      assert.equal(incompatible.production_asset_id,null)
      assert.equal((await one('select status from studio_print_master_resolution($1)',[incompatible.variant_id])).status,suffix==='landscape' ? 'orientation' : 'resolution')
    }
  }
  const preview = await one("select * from artwork_prints where artwork_id=$1 and size_code='A3' and is_active order by id limit 1",[artwork])
  await register(preview.id,'A3',297,420,null)
  for (const [size,w,h,status] of [['A3',297,420,'needs_validation'],['A0',841,1189,'needs_validation']]) {
    const variant = await save(size,'pending',w,h)
    assert.equal(variant.production_asset_id,null)
    const detail = await catalogService(nativeServiceDatabase(),actor).productDetails({productId:variant.productId})
    assert.equal(detail.productionAssets[variant.variant_id],undefined)
    assert.equal((await one('select status from studio_print_master_resolution($1)',[variant.variant_id])).status,status)
  }
  const { rows } = await db.query('select * from artwork_prints where artwork_id=$1 order by size', [artwork])
  assert.deepEqual(rows,before)
})

test('wallArtCosts uses the submitted address and exact framed Gelato UID while preserving manufacturing', async()=>{
  const {catalogService}=await import('./service.js')
  const {gelatoAdapter}=await import('./providers.js')
  const {id:sessionId}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"workflow":"wall_art","countries":["MX"]}') returning id`,[art,actor])
  const uid='frame_and_poster_product_frs_a2_frc_black_frm_aluminum_fixture'
  await one("insert into provider_catalog_products(provider_code,external_id,title) values('gelato',$1,'Framed aluminum')",[uid])
  await one(`insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification)
    values('gelato',$1,$1,$1,'{}')`,[uid])
  const {id:candidateId}=await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id)
    values($1,'gelato',$2,$2) returning id`,[sessionId,uid])
  const destination={line1:'Fixture 123',line2:'Unit 2',city:'Monterrey',region:'NL',postalCode:'64000',
    firstName:'Test',lastName:'Recipient',email:'test@example.test'}
  let responseMode='valid',quoteCalls=0
  const service=catalogService(nativeServiceDatabase(),actor,()=>gelatoAdapter('fixture-key',async(url,request)=>{
    if(url.includes('/products/'))return Response.json([{productUid:uid,country:'MX',currency:'MXN',quantity:1,price:400}])
    assert.equal(url,'https://order.gelatoapis.com/v4/orders:quote')
    quoteCalls++
    const body=JSON.parse(request.body)
    assert.deepEqual(body.recipient,{country:'MX',addressLine1:destination.line1,addressLine2:destination.line2,
      city:destination.city,state:destination.region,postCode:destination.postalCode,
      firstName:destination.firstName,lastName:destination.lastName,email:destination.email})
    assert.equal(body.products[0].productUid,uid)
    if(responseMode==='network')throw new Error('private upstream diagnostic')
    if(responseMode==='noMethods')return Response.json({quotes:[]})
    if(responseMode!=='valid')return Response.json({code:responseMode,message:'private upstream diagnostic'},{status:400})
    return Response.json({quotes:[{products:[{...body.products[0],price:425,currency:'MXN'}],
      shipmentMethods:[{shipmentMethodUid:'standard',price:130,currency:'MXN'}]}]})
  }))
  const input={sessionId,candidateIds:[candidateId],country:'MX',currency:'MXN',destination}
  const [valid]=await service.wallArtCosts(input)
  assert.equal(valid.manufacturingMinor,40000)
  assert.equal(valid.shippingMinor,13000)
  assert.equal(valid.shippingKind,'address')
  for(const [mode,code] of [
    ['noMethods','shipping_methods_unavailable'],['INVALID_PRODUCT_UID','shipping_product_invalid'],
    ['UNSUPPORTED_DESTINATION','shipping_destination_unsupported'],['INVALID_ADDRESS','shipping_address_invalid'],
    ['unknown-upstream','shipping_provider_rejected'],['network','shipping_provider_transient'],
  ]) {
    responseMode=mode
    const [failed]=await service.wallArtCosts(input)
    assert.equal(failed.manufacturingMinor,40000)
    assert.equal(failed.shippingMinor,null)
    assert.equal(failed.shippingErrorCode,code)
    assert.doesNotMatch(JSON.stringify(failed),/private upstream diagnostic|Fixture 123|test@example/)
  }
  const callsBefore=quoteCalls
  const [incomplete]=await service.wallArtCosts({...input,destination:{...destination,postalCode:''}})
  assert.equal(incomplete.shippingErrorCode,'shipping_address_invalid')
  assert.equal(quoteCalls,callsBefore)
})

test('Gelato Canvas saves the exact UID with size, material, thickness and construction',async()=>{
  const {catalogService}=await import('./service.js')
  const uid='canvas_12x16-inch-300x400-mm_canvas_wood-fsc-slim_4-0_ver'
  const attributes={UnifiedCanvasFormat:'12x16-inch-300x400-mm',CanvasMaterial:'canvas',
    CanvasThicknessType:'wood-fsc-slim',CanvasFrame:'fsc-wood',Orientation:'ver',ProductModel:'slim'}
  const supplierVariant={externalVariantId:uid,sku:uid,attributes,widthMm:304.8,heightMm:406.4}
  const supplierProduct={externalId:uid,title:'Canvas',supportedCountries:['MX'],variants:[supplierVariant]}
  const service=catalogService(nativeServiceDatabase(),actor,()=>({
    definition:async()=>({attributes:Object.entries(attributes).map(([id,value])=>({id,title:id,values:[{id:value,title:value}]}))}),
    search:async()=>({items:[supplierProduct],pagination:{offset:0,sourceCount:1}}),
    product:async()=>supplierProduct,
  }))
  const {id:artworkId}=await one("insert into artworks(id,title,sku,primary_image_url) values(gen_random_uuid(),'Studio master fixture','MASTER-CANVAS','/fixture.webp') returning id")
  const {id:sessionId}=await service.createSession({artworkId,workflow:'wall_art',providers:['gelato'],countries:['MX'],requireValidatedMasters:true})
  const input={provider:'gelato',catalogId:'canvas',presentationId:'jbu:canvas:canvas',country:'MX',selection:{}}
  const {candidates:[candidate]}=await service.nativeConfigure(input)
  assert.deepEqual(candidate.attributes,{size:attributes.UnifiedCanvasFormat,material:'canvas',
    stretcher_thickness:'wood-fsc-slim',canvas_construction:'fsc-wood',orientation:'ver',product_model:'slim'})
  const exact={...input,sessionId,externalId:uid,variantId:uid}
  await one("update artwork_prints set is_active=false where artwork_id=$1 and size_code='12X16IN'",[artworkId])
  const chosenPrint=await one("select id from artwork_prints where artwork_id=$1 and size_code='12X16IN'",[artworkId])
  await assert.rejects(service.addNativeCandidate({...exact,artworkPrintId:chosenPrint.id}),{code:'studio_artwork_print_required'})
  assert.ok(!(await service.artworkAssets({artworkId})).availablePrints.some(row=>row.id===chosenPrint.id))
  await one('update artwork_prints set is_active=true where id=$1',[chosenPrint.id])
  const draftCandidate=await service.addNativeCandidate({...exact,artworkPrintId:chosenPrint.id})
  await one('update artwork_prints set is_active=false where id=$1',[chosenPrint.id])
  await assert.rejects(service.saveWallArtDrafts({sessionId,products:[{group:'canvas',titleEs:'Canvas test',
    variants:[{candidateId:draftCandidate.id,artworkPrintId:chosenPrint.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}]}]}),{code:'studio_artwork_print_required'})
  assert.equal((await one('select is_active from artwork_prints where id=$1',[chosenPrint.id])).is_active,false)
  await one('update artwork_prints set is_active=true where id=$1',[chosenPrint.id])
  const printId=(await one("insert into artwork_prints(id,artwork_id,size,edition_type) values(gen_random_uuid(),$1,'12X16IN','OPEN') returning id",[artworkId])).id
  await one(`insert into print_asset_generations(revision_id,production_file_path,artwork_id,print_id,size,is_current,production_status,layout,effective_dpi,master_approved_at)
    values(gen_random_uuid(),'master-canvas.jpg',$1,$2,'12X16IN',true,'MASTER_READY',$3,300,now())`,[artworkId,printId,JSON.stringify({
    paperWidthMm:304.8,paperHeightMm:406.4,width:3600,height:4800,sourceWidth:2400,sourceHeight:3200,
  })])
  const refreshed=await service.artworkAssets({artworkId})
  assert.equal(refreshed.revisions.length,1)
  assert.equal(refreshed.revisions[0].orientation,'portrait')
  assert.equal(refreshed.revisions[0].production_file_path,undefined)
  const {id:candidateId}=await service.addNativeCandidate({...exact,artworkPrintId:chosenPrint.id})
  const [product]=await service.saveWallArtDrafts({sessionId,products:[{group:'canvas',titleEs:'Canvas test',
    variants:[{candidateId,artworkPrintId:chosenPrint.id,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]}]}]})
  const detail=await service.productDetails({productId:product})
  const [saved]=detail.variants
  await one('update artwork_prints set is_active=false where id=$1',[chosenPrint.id])
  await assert.rejects(service.transitionPublication({productId:product,variantId:saved.id,action:'publish'}),{code:'studio_artwork_print_required'})
  assert.deepEqual(await service.publishStudioVariants({productId:product,variantIds:[saved.id]}),
    [{variantId:saved.id,published:false,problems:['studio_artwork_print_required']}])
  assert.equal(saved.provider_product_mappings[0].external_variant_id,uid)
  assert.deepEqual(Object.fromEntries(saved.product_variant_attribute_values.map(row=>[row.attribute_code,row.text_value ?? row.enum_value])),
    {...candidate.attributes,commercial_family:'canvas',orientation:'portrait',jbu_border:'0 mm'})
  assert.deepEqual([Number(saved.wall_art_mockups.width_mm),Number(saved.wall_art_mockups.height_mm)],[304.8,406.4])
})



test('market quotes reuse the existing Gelato UID and distinguish unavailable and transient rows',async()=>{
  const {catalogService}=await import('./service.js')
  const ids=['a','b','c','d']
  const targets=ids.map((id,i)=>({variant_id:id,candidate_id:'candidate-'+id,mapping_id:'mapping-'+id,
    uid:['shared','shared','missing','transient'][i]}))
  const calls=[]
  const expiresAt=new Date(Date.now()+60000).toISOString()
  const fixtureDb={
    rpc(name,input) {
      assert.equal(name,'studio_gelato_market_targets')
      assert.deepEqual(input,{_product:'product',_variants:ids})
      return {data:targets}
    },
    from(table) {
      if(table==='price_books')return {select:()=>({eq:()=>({maybeSingle:async()=>({
        data:{status:'active',country:'US',currency:'USD',channel:'storefront'},
      })})})}
      assert.equal(table,'provider_quotes')
      return {insert(rows) {
        assert.deepEqual(rows.map(row=>[row.country,row.currency,row.options.variantId,row.options.uid]),
          [['US','USD','a','shared'],['US','USD','b','shared']])
        return {select:()=>({data:rows.map(row=>({...row,id:'quote-'+row.options.variantId}))})}
      }}
    },
  }
  const service=catalogService(fixtureDb,actor,()=>({
    async marketShipping(input) {
      calls.push(['shipping',input])
      return {shared:{shippingMinor:500,shippingCurrency:'USD',shippingExpiry:expiresAt,shippingKind:'flat'}}
    },
    async marketPrice({variantId}) {
      calls.push(['price',variantId])
      if(variantId==='transient')throw Object.assign(new Error('retry'),{code:'provider_rate_limited'})
      return {manufacturingMinor:variantId==='missing' ? null : 2000}
    },
  }))
  const results=await service.quoteStudioMarket({productId:'product',bookId:'us-usd',variantIds:ids})
  assert.deepEqual(calls.filter(([kind])=>kind==='shipping'),
    [['shipping',{country:'US',currency:'USD',variantIds:['shared','missing','transient']}]])
  assert.deepEqual(calls.filter(([kind])=>kind==='price').map(([,uid])=>uid).sort(),['missing','shared','transient'])
  assert.deepEqual(results.map(row=>[row.variantId,row.status,row.quoteId]),[
    ['a','quoted','quote-a'],['b','quoted','quote-b'],['c','unavailable',undefined],['d','quote_failed',undefined],
  ])
})

test('public tracking attempts are bounded and the limiter is service-only',async()=>{
  const key='1'.repeat(64)
  for(let i=0;i<10;i++)assert.equal((await one('select consume_order_tracking_attempt($1) ok',[key])).ok,true)
  assert.equal((await one('select consume_order_tracking_attempt($1) ok',[key])).ok,false)
  const access=await one("select has_function_privilege('anon','public.consume_order_tracking_attempt(text)','execute') allowed")
  assert.equal(access.allowed,false)
})

test('a generated A2 master with a verified 5% border prepares its paid Gelato line', async () => {
  await db.exec('alter table product_discovery_selections add column if not exists artwork_print_id uuid')
  await db.exec('alter table print_asset_generations add column if not exists preview_image_url text')
  await db.exec(await migration('20270120_exact_studio_print_border.sql'))
  const {id: artwork} = await one("insert into artworks(id,title,sku,primary_image_url) values(gen_random_uuid(),'Generated master','GENERATED-MASTER','/art.webp') returning id")
  const source = await one("select id from artwork_prints where artwork_id=$1 and size_code='A2' limit 1", [artwork])
  const {id: session} = await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"workflow":"wall_art","countries":["MX"],"providers":["gelato"]}') returning id`, [artwork,actor])
  const {id: candidateId} = await one(`insert into product_discovery_candidates
    (session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
    values($1,'gelato','paper','paper','{"variant":{"widthMm":420,"heightMm":594,"printAreas":[{"required":true,"recommendedDpi":300}]}}') returning id`, [session])
  const {ids:[product]} = await one('select save_wall_art_studio($1,$2,$3) ids', [actor,session,JSON.stringify([{
    family:'fine_art_print',titleEs:'Maestro generado',titleEn:'Generated master',
    variants:[{candidateId,configuration:{},attributes:{size:'A2',orientation:'portrait'},
      fit:'contain',borderMm:21,scenes:['gallery'],primaryScene:'gallery',prices:[]}],
  }])])
  const mapping = await one('select m.* from provider_product_mappings m join product_variants v on v.id=m.product_variant_id where v.product_id=$1', [product])
  await one('update wall_art_mockups set border_mm=21 where variant_id=$1', [mapping.product_variant_id])
  const layout = {algorithmVersion:3,width:4961,height:7016,paperWidthMm:420,paperHeightMm:594,outputDpi:300,
    fitStrategy:'contain',borderSpec:{unit:'percent',value:5},borderValidation:'estimated-white-edges',
    marginsMm:{left:20.3,right:20.3,top:35,bottom:35}}
  const generated = {kind:'primary',sourceSha256:'a'.repeat(64),effectiveDpi:300,sourceEffectiveDpi:210}
  const {revision_id: revision} = await one(`insert into print_asset_generations
    (revision_id,artwork_id,print_id,size,is_current,production_status,production_file_path,layout,effective_dpi,master_approved_at,master_source_ref)
    values(gen_random_uuid(),$1,$2,'A2',true,'MASTER_READY','generated-a2.jpg',$3,300,now(),$4) returning revision_id`,
  [artwork,source.id,JSON.stringify(layout),JSON.stringify(generated)])
  const resolution = () => one('select * from studio_print_master_resolution($1)', [mapping.product_variant_id])
  assert.equal((await resolution()).status,'derived_border')

  await db.exec(await migration('20270123_generated_master_fulfillment.sql'))
  assert.equal((await resolution()).revision_id,revision)
  const manual = await one('update print_asset_generations set master_source_ref=$2 where revision_id=$1 returning master_source_ref',
    [revision,JSON.stringify({kind:'prepared_files',effectiveDpi:300})])
  assert.equal(manual.master_source_ref.kind,'prepared_files')
  assert.equal((await resolution()).status,'derived_border')
  await one('update print_asset_generations set master_source_ref=$2 where revision_id=$1',[revision,JSON.stringify(generated)])
  await one('update wall_art_mockups set border_mm=25 where variant_id=$1',[mapping.product_variant_id])
  assert.equal((await resolution()).status,'derived_border')
  await one('update wall_art_mockups set border_mm=21 where variant_id=$1',[mapping.product_variant_id])
  const variant = mapping.product_variant_id
  const {id:checkout} = await one(`insert into fine_art_checkouts(buyer_id,country,currency,lines,stripe_session_id)
    values(null,'MX','MXN',$1,'cs_test_generated_master') returning id`,[JSON.stringify([{
      artworkId:artwork,variantId:variant,title:'Generated master',sku:'GENERATED-MASTER',quantity:1,amountMinor:40000,image:'/art.webp',
      editionType:'OPEN',supplierConfiguration:[{provider:'gelato',variant:mapping.external_variant_id,configuration:mapping.external_configuration}],
    }])])
  await db.exec('alter table orders add column if not exists shipping_amount numeric, add column if not exists shipping_amount_mxn numeric')
  await db.exec(await migration('20270124_stripe_discounts.sql'))
  await db.exec("insert into stripe_discount_receipts values('cs_test_generated_master','MXN',40000,40000,0,0,'FREE',1)")
  const fulfill = () => one(`select fulfill_fine_art_checkout($1,'cs_test_generated_master',null,'test@example.test',
    'Buyer',null,'{"country":"MX"}',400,'MXN',40000,null,$2) data`,
    [checkout,JSON.stringify({[variant]:{quantity:1,subtotal:40000,currency:'mxn'}})])
  const {data:purchase}=await fulfill()
  assert.equal((await fulfill()).data.orderId,purchase.orderId)
  const order=await one('select * from orders where id=$1',[purchase.orderId])
  assert.equal(Number(order.charged_amount),0)
  assert.equal(Number(order.total_amount_mxn),0)
  assert.equal(Number(order.stripe_discount),400)
  assert.equal(order.stripe_promotion_code,'FREE')
  const {id:item} = await one('select id from order_items where order_id=$1',[purchase.orderId])
  await one('select link_paid_catalog_master($1,$2,$3)',[actor,item,mapping.id])
  const job = await one('select state,snapshot,provider_order_id from catalog_fulfillment_jobs where order_item_id=$1',[item])
  assert.equal(job.state,'pending_review')
  assert.equal(job.snapshot.revisionId,revision)
  assert.equal(job.provider_order_id,null)
  await db.exec(await migration('20270201_gelato_groups.sql'))
  await db.exec(await migration('20270202_gelato_canvas_files.sql'))
  const line={itemReferenceId:item,productUid:job.snapshot.externalVariantId,quantity:1,configuration:job.snapshot.configuration}
  const quote={id:actor,options:[{method:'standard'}],currency:'MXN',expiresAt:new Date(Date.now()+600000).toISOString()}
  await db.query('insert into gelato_groups(order_id,quote) values($1,$2)',[purchase.orderId,JSON.stringify(quote)])
  const claim=lines=>one("select claim_gelato_group($1,$2,$1,'standard',false,$3,$4) files",
    [actor,purchase.orderId,JSON.stringify(lines),JSON.stringify(order.shipping_address)])
  await assert.rejects(claim([{...line,quantity:2}]),/fulfillment_not_eligible/)
  await assert.rejects(claim([{...line,productUid:'wrong'}]),/fulfillment_not_eligible/)
  const claims=await Promise.allSettled([claim([line]),claim([line])])
  assert.equal(claims.filter(row=>row.status==='fulfilled').length,1,JSON.stringify(claims))
  assert.deepEqual(claims.find(row=>row.value).value.files,{[item]:'generated-a2.jpg'})
  await assert.rejects(claim([line]),/fulfillment_already_claimed/)

})

test('new sessions cannot duplicate a mapped print, and rollback leaves the original intact',async()=>{
  const listed=async()=> (await db.query('select id from public_fine_art_variant_ids(null,null) order by id')).rows
  const before=await listed()
  assert.ok(before.length)
  await db.exec(await migration('20270126_wall_art_identity.sql'))
  assert.deepEqual(await listed(),before)
  const original=await one(`select c.*,v.artwork_print_id,v.sku,v.id original_id,s.artwork_id from product_discovery_candidates c
    join product_discovery_sessions s on s.id=c.session_id
    join product_discovery_selections d on d.candidate_id=c.id
    join product_variants v on v.id=d.product_variant_id where v.artwork_print_id is not null and c.external_id='paper'
    and v.sku like 'WALL-%' and c.catalog_snapshot->'variant'->>'widthMm'='420' limit 1`)
  const session=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
    values($1,$2,'{"workflow":"wall_art","countries":["MX"],"providers":["gelato"]}') returning id`,[original.artwork_id,actor])
  const candidate=await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
    values($1,'gelato','paper','paper',$2) returning id`,[session.id,JSON.stringify(original.catalog_snapshot)])
  const payload=[{family:'fine_art_print',titleEs:'Repetido',titleEn:'Duplicate',variants:[{candidateId:candidate.id,artworkPrintId:original.artwork_print_id,
    configuration:{},attributes:{size:'A2'},fit:'contain',borderMm:21,scenes:['gallery'],primaryScene:'gallery',prices:[]}]}]
  await assert.rejects(one('select save_wall_art_studio($1,$2,$3)',[actor,session.id,JSON.stringify(payload)]),/studio_variant_exists/)
  assert.equal((await one('select sku from product_variants where id=$1',[original.original_id])).sku,original.sku)
  assert.equal(await one("select id from products where title_es='Repetido'"),undefined)
})

test('Studio persists commercial identities separately from technical families and exact supplier snapshots',async()=>{
  const {wallArtProductFamily}=await import('./wallArt.js')
  const {commercialFamily}=await import('./wallArtIdentity.js')
  const {id:artwork}=await one("insert into artworks(id,title,sku,primary_image_url) values(gen_random_uuid(),'Identity','IDENTITY-FIXTURE','/art.webp') returning id")
  const {id:artworkPrintId}=await one("select id from artwork_prints where artwork_id=$1 and size_code='A2' limit 1",[artwork])
  // Synthetic A2 rectangles isolate storage from real catalog size availability.
  for(const [catalogId,group,expected] of [
    ['posters','poster','poster'],['fine-art','fine_art_print','fine_art_print'],
    ['framed-posters','framed_print','framed_poster'],['fine-art-framed-poster','framed_print','framed_fine_art'],
    ['canvas','canvas','canvas'],['framed-canvas','framed_canvas','framed_canvas'],
    ['acrylic','acrylic','acrylic'],['metallic','metal','metal'],
  ]){
    const uid='fixture-'+catalogId
    const variant={widthMm:420,heightMm:594,externalVariantId:uid,attributes:{Orientation:'ver',ProductModel:uid}}
    const snapshot={catalogId,variant}
    await one("insert into provider_catalog_products(provider_code,external_id,title) values('gelato',$1,$1)",[uid])
    await one("insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification) values('gelato',$1,$1,$1,$2)",[uid,JSON.stringify(variant)])
    const {id:session}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
      values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[artwork,actor])
    const {id:candidateId}=await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
      values($1,'gelato',$2,$2,$3) returning id`,[session,uid,JSON.stringify(snapshot)])
    const attributes={size:'A2',commercial_family:commercialFamily('gelato',catalogId,variant.attributes,uid,group)}
    const args=[actor,session,JSON.stringify([{family:wallArtProductFamily(group),titleEs:uid,titleEn:uid,variants:[{
      candidateId,artworkPrintId,attributes,sourceSnapshot:snapshot,configuration:{},fit:'contain',borderMm:0,scenes:['gallery'],primaryScene:'gallery',prices:[],
    }]}])]
    const save=()=>one('select save_wall_art_studio($1,$2,$3) ids',args)
    const saved=await save()
    assert.deepEqual(await save(),saved)
    const row=await one(`select m.external_variant_id, m.enabled, p.family_code, a.text_value, c.catalog_snapshot
      from products p join product_variants v on v.product_id=p.id
      join product_variant_attribute_values a on a.variant_id=v.id and a.attribute_code='commercial_family'
      join provider_product_mappings m on m.product_variant_id=v.id
      join product_discovery_selections s on s.product_variant_id=v.id
      join product_discovery_candidates c on c.id=s.candidate_id where p.id=$1`,[saved.ids[0]])
    assert.equal(row.text_value,expected)
    assert.equal(row.external_variant_id,uid)
    assert.equal(row.enabled,false)
    assert.deepEqual(row.catalog_snapshot,snapshot)
    if(group==='metal')assert.equal(row.family_code,'metal')
  }
})

test('V12 control: 44 wood selections, two borders per UID, repeat and new session',async()=>{
  // The legacy fixture predates the per-print unique indexes installed on 20261230.
  const ddl=await migration('20261230_print_presentations.sql')
  await db.exec(ddl.slice(ddl.indexOf('alter table public.product_discovery_selections drop constraint'),ddl.indexOf('create or replace function public.set_studio_print_selection')))
  const {catalogService}=await import('./service.js')
  const service=catalogService(nativeServiceDatabase(),actor)
  const {id:artwork}=await one("insert into artworks(id,title,sku,primary_image_url) values(gen_random_uuid(),'V12 control','V12-CONTROL','/fixture.webp') returning id")
  const formats=['A1','A2','A3','A4','A0']
  const sources=new Map()
  for(const size of formats){
    const ids=[]
    for(const border of [5,10]){
      const row=await one(`insert into artwork_prints(id,artwork_id,size,size_code,edition_type,is_active,border_unit,border_value,orientation)
        values(gen_random_uuid(),$1,$2,$2,'OPEN',true,'percent',$3,'portrait') returning id`,[artwork,size,border])
      ids.push(row.id)
    }
    sources.set(size,ids)
  }
  const inputs=[]
  for(const size of formats){
    const dims=await one('select width_mm,height_mm from artwork_print_sizes where code=$1',[size])
    for(const [color,profile] of [['black','w12xt22-mm'],['black','w20xt20-mm'],['white','w12xt22-mm'],['white','w20xt20-mm'],['dark-wood','w12xt22-mm']]){
      if(inputs.length===22)break
      const uid='framed_fine_arts_poster_geo_simplified_product_12-0_'+color+'_wood_'+profile+'_plexiglass_ver_'+size.toLowerCase()+'_'+size.toLowerCase()+'_200-gsm-80lb-enhanced-uncoated'
      const variant={widthMm:+dims.width_mm,heightMm:+dims.height_mm,externalVariantId:uid,countries:['MX'],attributes:{FrameColor:color,FrameMaterial:'wood',FrameProperties:profile,Orientation:'ver',UnifiedPaperFormat:size}}
      const snapshot={mode:'native_v1',groupKey:'wood',family:'framed_print',catalogId:'fine-art-framed-poster',variant}
      await one("insert into provider_catalog_products(provider_code,external_id,title) values('gelato',$1,$1)",[uid])
      await one("insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification) values('gelato',$1,$1,$1,$2)",[uid,JSON.stringify(variant)])
      inputs.push({size,uid,snapshot})
    }
  }
  async function selection(){
    const {id:sessionId}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
      values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[artwork,actor])
    const variants=[]
    for(const {size,uid,snapshot} of inputs){
      const {id:candidateId}=await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
        values($1,'gelato',$2,$2,$3) returning id`,[sessionId,uid,JSON.stringify(snapshot)])
      for(const artworkPrintId of sources.get(size))variants.push({candidateId,artworkPrintId,configuration:{},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]})
    }
    await one("update product_discovery_sessions set criteria=criteria||jsonb_build_object('matrixSelections',$1::jsonb) where id=$2",[JSON.stringify(variants),sessionId])
    return {sessionId,products:[{group:'framed_print',titleEs:'V12 Wood',variants}]}
  }
  const input=await selection()
  const last=input.products[0].variants.at(-1).artworkPrintId
  await one('update artwork_prints set is_active=false where id=$1',[last])
  await assert.rejects(service.saveWallArtDrafts(input),{code:'studio_artwork_print_required'})
  await one('update artwork_prints set is_active=true where id=$1',[last])
  const ids=await service.saveWallArtDrafts(input)
  assert.deepEqual(await service.saveWallArtDrafts(input),ids)
  await assert.rejects(service.saveWallArtDrafts(await selection()),/studio_variant_exists/)
  const result=await one(`select count(distinct v.id)::int variants,count(distinct v.sku)::int skus,count(distinct v.product_id)::int parents,
    count(*) filter(where a.border_value=5)::int five,count(*) filter(where a.border_value=10)::int ten
    from products p join product_variants v on p.id=v.product_id join artwork_prints a on a.id=v.artwork_print_id
    where a.artwork_id=$1`,[artwork])
  assert.deepEqual(result,{variants:44,skus:44,parents:1,five:22,ten:22})
})

test('explicit physical repair inserts only absent attributes once and rejects published parents',async()=>{
  await db.exec(await migration('20270127_studio_missing_attributes.sql'))
  const row=await one("select v.id,v.product_id from product_variants v join products p on p.id=v.product_id where p.title_es='V12 Wood' limit 1")
  const repair=()=>one('select complete_studio_draft_attributes($1,$2) n',[actor,row.id])
  await one("delete from product_variant_attribute_values where variant_id=$1 and attribute_code='frame_color'",[row.id])
  assert.equal((await repair()).n,1)
  assert.equal((await repair()).n,0)
  await one("update products set status='published' where id=$1",[row.product_id])
  await assert.rejects(repair(),/product_reference_only/)
})


test('360 unprepared framed variants save atomically without invoking the master resolver',async()=>{
  const sql=await migration('20270128_studio_draft_master_fast_path.sql')
  await db.exec(sql)
  await db.exec(sql)
  await db.exec('begin')
  try{
    // A call here would reproduce the expensive path on an empty print.
    await db.exec(`create or replace function public.link_studio_print_master(_variant uuid)
      returns void language plpgsql as $$ begin raise exception 'unexpected master lookup'; end $$`)
    const {id:artwork}=await one("insert into artworks(id,title,sku,primary_image_url) values(gen_random_uuid(),'V08','V08-BULK','/fixture.webp') returning id")
    const {id:session}=await one(`insert into product_discovery_sessions(artwork_id,created_by,criteria)
      values($1,$2,'{"workflow":"wall_art","providers":["gelato"],"countries":["MX"]}') returning id`,[artwork,actor])
    const variants=[]
    for(const size of ['A1','A2','A3']){
      const dims=await one('select width_mm,height_mm from artwork_print_sizes where code=$1',[size])
      const prints=[]
      for(const border of [5,10]){
        const {id}=await one(`insert into artwork_prints(id,artwork_id,size,size_code,edition_type,is_active,border_unit,border_value,orientation)
          values(gen_random_uuid(),$1,$2,$2,'OPEN',true,'percent',$3,'portrait') returning id`,[artwork,size,border])
        prints.push(id)
      }
      for(let i=0;i<60;i++){
        const uid='fixture-framed-'+size+'-'+i
        const variant={widthMm:+dims.width_mm,heightMm:+dims.height_mm,externalVariantId:uid,attributes:{Orientation:'ver',FrameMaterial:'wood'}}
        const snapshot={catalogId:'framed-posters',variant}
        await one("insert into provider_catalog_products(provider_code,external_id,title) values('gelato',$1,$1)",[uid])
        await one("insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku,specification) values('gelato',$1,$1,$1,$2)",[uid,JSON.stringify(variant)])
        const {id:candidateId}=await one(`insert into product_discovery_candidates(session_id,provider_code,external_id,external_variant_id,catalog_snapshot)
          values($1,'gelato',$2,$2,$3) returning id`,[session,uid,JSON.stringify(snapshot)])
        for(const artworkPrintId of prints)variants.push({candidateId,artworkPrintId,configuration:{},sourceSnapshot:snapshot,
          attributes:{size,orientation:'ver',commercial_family:'framed_poster'},fit:'contain',scenes:['gallery'],primaryScene:'gallery',prices:[]})
      }
    }
    await one("update product_discovery_sessions set criteria=criteria||jsonb_build_object('matrixSelections',$1::jsonb) where id=$2",
      [JSON.stringify(variants.map(({candidateId,artworkPrintId,configuration})=>({candidateId,artworkPrintId,configuration}))),session])
    const save=()=>one('select save_wall_art_studio($1,$2,$3) ids',[actor,session,JSON.stringify([{family:'framed_print',titleEs:'V08 Wood',titleEn:'V08 Wood',variants}])])
    const saved=await save()
    assert.deepEqual(await save(),saved)
    assert.equal(saved.ids.length,1)
    const {catalogService}=await import('./service.js')
    const database=nativeServiceDatabase()
    const calls=[]
    const service=catalogService({...database,rpc(name,args){
      calls.push(name)
      return database.rpc(name,args)
    }},actor)
    const initial=await service.productDetails({productId:saved.ids[0]})
    assert.equal(initial.variants.length,360)
    assert.equal(initial.selections.length,360)
    assert.deepEqual(calls,['fine_art_studio_default_mockups'])
    const result=await one(`select count(distinct v.sku)::int n,count(distinct v.artwork_print_id)::int prints,
      count(distinct m.external_variant_id)::int uids,count(m.production_asset_id)::int masters,
      count(*) filter(where a.border_value=5)::int five,count(*) filter(where a.border_value=10)::int ten
      from product_variants v join provider_product_mappings m on m.product_variant_id=v.id
      join artwork_prints a on v.artwork_print_id=a.id where v.product_id=$1`,[saved.ids[0]])
    assert.deepEqual(result,{n:360,prints:6,uids:180,masters:0,five:180,ten:180})
  }finally{await db.exec('rollback')}
})

test('preview repair preserves the print, updates only matching automatic views and rejects stale saves',async()=>{
  await db.exec('begin')
  try{
    await db.exec('alter table artwork_prints add column if not exists preview_width_px int,add column if not exists preview_height_px int')
    const ddl=await migration('20270129_refresh_print_preview.sql')
    await db.exec(ddl)
    await db.exec(ddl)
    const p=await one(`select a.* from artwork_prints a join product_variants v on v.artwork_print_id=a.id
      join products pr on pr.id=v.product_id where pr.title_es='V12 Wood' and a.border_value=5 limit 1`)
    await one("update artworks set status='AVAILABLE',primary_image_url='/original.jpg' where id=$1",[p.artwork_id])
    await one("update artwork_prints set image_url='/original.jpg' where id=$1",[p.id])
    await one("update wall_art_mockups set source_url='/original.jpg',border_mm=10 where variant_id in (select id from product_variants where artwork_print_id=$1)",[p.id])
    const path='https://example.org/storage/v1/object/public/artworks/print-previews/'+p.artwork_id+'/'+p.size_code.toLowerCase()+'/'+p.id+'/attempt/preview.webp'
    const save=()=>one("select prepare_missing_print_preview($1,$2,$3,'portrait',5,'/original.jpg',$4,509,720) n",[p.artwork_id,p.id,p.size_code,path])
    assert.ok((await save()).n>0)
    const updated=await one('select * from artwork_prints where id=$1',[p.id])
    assert.deepEqual(updated,{...p,image_url:path,preview_is_prepared:true,preview_width_px:509,preview_height_px:720})
    assert.equal((await one('select count(*)::int n from wall_art_mockups m join product_variants v on v.id=m.variant_id where v.artwork_print_id=$1 and (m.source_url<>$2 or m.border_mm<>0)',[p.id,path])).n,0)
    await assert.rejects(save(),/preview_changed/)
  }finally{await db.exec('rollback')}
})

test('new paid Canvas order claims all four distinct masters together for five units',async()=>{
  await db.exec('begin')
  try {
    const {id:product}=await one("insert into products(sku,family_code,title_es) values('GROUP-CANVAS','canvas','Canvas') returning id")
    await db.query("insert into artwork_products(artwork_id,product_id,relationship_type,is_primary) values($1,$2,'derived',true)",[art,product])
    await db.exec("insert into provider_catalog_products(provider_code,external_id,title) values('gelato','canvas-group','Canvas')")
    const items=[],paid={},mappings={}
    for(const [size,border,quantity] of [['40X50CM',5,2],['40X50CM',10,1],['30X40CM',20,1],['50X70CM',20,1]]){
      const sku='GROUP-'+size+'-'+border
      const uid='fixture-canvas-'+size
      const {id:source}=await one(`insert into artwork_prints(id,artwork_id,size,size_code,edition_type,is_active,border_unit,border_value)
        values(gen_random_uuid(),$1,$2,$2,'OPEN',true,'percent',$3) returning id`,[art,size,border])
      const {id:variantId}=await one(`insert into product_variants(product_id,sku,fulfillment_type,inventory_policy,artwork_print_id)
        values($1,$2,'provider','made_to_order',$3) returning id`,[product,sku,source])
      await db.query("insert into provider_catalog_variants(provider_code,external_id,external_variant_id,external_sku) values('gelato','canvas-group',$1,$1) on conflict do nothing",[uid])
      const {id:mapping}=await one(`insert into provider_product_mappings(product_variant_id,provider_code,external_id,external_variant_id)
        values($1,'gelato','canvas-group',$2) returning id`,[variantId,uid])
      const path=sku+'.jpg'
      const {id:asset}=await one(`insert into art_assets(artwork_id,asset_type,visibility,storage_bucket,storage_path)
        values($1,'production_derivative','private','print-masters',$2) returning id`,[art,path])
      await db.query(`insert into print_asset_generations(revision_id,artwork_id,print_id,size,is_current,production_status,production_file_path,master_approved_at)
        values(gen_random_uuid(),$1,$2,$3,true,'MASTER_READY',$4,now())`,[art,source,size,path])
      await one("select enable_catalog_provider_mapping($1,$2,$3,array['MX'])",[actor,mapping,asset])
      mappings[sku]=mapping
      items.push({artworkId:art,variantId,title:'Canvas',sku,quantity,amountMinor:10000,currency:'MXN',image:'/fixture.webp',
        editionType:'OPEN',supplierConfiguration:[{provider:'gelato',variant:uid,configuration:{}}]})
      paid[variantId]={quantity,subtotal:quantity*10000,currency:'mxn'}
    }
    const {id:checkout}=await one(`insert into fine_art_checkouts(buyer_id,country,currency,lines,stripe_session_id)
      values(null,'MX','MXN',$1,'cs_test_group') returning id`,[JSON.stringify(items)])
    const {data:{orderId}}=await one(`select fulfill_fine_art_checkout($1,'cs_test_group',null,'buyer@example.test','Buyer',null,
      '{"country":"MX"}',500,'MXN',50000,null,$2) data`,[checkout,JSON.stringify(paid)])
    const rows=(await db.query('select * from order_items where order_id=$1',[orderId])).rows
    assert.equal(rows.length,4)
    assert.equal(rows.reduce((sum,row)=>sum+row.quantity,0),5)
    const lines=rows.map(row=>({itemReferenceId:row.id,productUid:row.catalog_configuration_snapshot.supplierConfiguration[0].variant,
      configuration:{},quantity:row.quantity}))
    const quote={id:actor,options:[{method:'std'}],currency:'MXN',expiresAt:new Date(Date.now()+600000).toISOString()}
    await db.query('insert into gelato_groups(order_id,quote) values($1,$2)',[orderId,JSON.stringify(quote)])
    const claim=()=>one("select claim_gelato_group($1,$2,$1,'std',false,$3,$4) files",[actor,orderId,JSON.stringify(lines),'{"country":"MX"}'])
    for(const row of rows)await one('select prepare_catalog_fulfillment($1,$2,$3)',[actor,row.id,mappings[row.sku_snapshot]])
    await db.query(`insert into gelato_canvas_files(file_key,job_id,revision_id,uid,plan)
      select 'fixture',id,(snapshot->>'revisionId')::uuid,snapshot->>'externalVariantId','{}'
      from catalog_fulfillment_jobs where order_id=$1 limit 1`,[orderId])
    const first=await one('select * from claim_canvas_file()')
    assert.equal(first.state,'running')
    assert.equal((await db.query('select * from claim_canvas_file()')).rows.length,0)
    await db.exec("update gelato_canvas_files set started_at=now()-interval '13 minutes'")
    assert.notEqual((await one('select * from claim_canvas_file()')).attempt,first.attempt)
    await db.exec('savepoint pending')
    await db.query("update print_asset_generations set master_approved_at=null where production_file_path=$1",[rows[3].sku_snapshot+'.jpg'])
    await assert.rejects(claim(),/fulfillment_not_eligible/)
    await db.exec('rollback to pending')
    assert.deepEqual((await claim()).files,Object.fromEntries(rows.map(row=>[row.id,row.sku_snapshot+'.jpg'])))
  }finally{await db.exec('rollback')}
})

test('on-demand curation reuses Studio identity and expires private offers',async()=>{
  const {exerciseCuration}=await import('./curationFixture.js')
  await exerciseCuration(db,migration,actor)
})
