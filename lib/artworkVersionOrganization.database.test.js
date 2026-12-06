import { beforeEach, afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { versionOrganizationSnapshot, versionBranchIds } from './artworkVersionOrganization.js'

const A='10000000-0000-0000-0000-000000000001', B='10000000-0000-0000-0000-000000000002'
const C='10000000-0000-0000-0000-000000000003', D='10000000-0000-0000-0000-000000000004'
const E='10000000-0000-0000-0000-000000000005', actor='20000000-0000-0000-0000-000000000001'
let db
const load = name => readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8')
const rows = () => db.query('select * from artworks order by id').then(r=>r.rows)
const snapshot = async ids => versionOrganizationSnapshot((await rows()).filter(r=>ids.includes(r.id)))
const organize = async (id,target,mode='branch',before=null,expected=null,who=actor) => db.query(
  'select organize_artwork_versions($1,$2,$3,$4,$5::jsonb,$6)',
  [id,target,mode,before,JSON.stringify(expected||await snapshot(target===null ? [A,B,C] : [A,B,C,D,E])),who])

beforeEach(async()=>{
  db=new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table user_roles(user_id uuid,role text);
    insert into user_roles values('${actor}','admin');
    create table artworks(id uuid primary key,sku text,title text,title_en text,
      version_parent_id uuid references artworks(id),version_kind text,is_historical_version boolean default false,
      version_published_at timestamptz,version_display_order integer,historical_version_number integer,
      ownership_status text default 'AVAILABLE',pending_claim_group_id uuid,pending_claim_source text,
      availability_status text default 'NOT_FOR_SALE',status text default 'AVAILABLE',accepts_offers boolean default false,
      physical_edition_type text default 'UNIQUE',physical_edition_sales_enabled boolean default false,
      physical_edition_sales_activated_at timestamptz,current_owner_id uuid,pending_owner_id uuid,reserved_order_id uuid,
      claim_token text,certificate_hash text,certificate_issued_at timestamptz,certificate_number text,
      artist_profile_id uuid,primary_image_url text,base_price_mxn numeric default 0,
      created_at timestamptz default now(),updated_at timestamptz,
      check ((version_parent_id is null and version_kind is null and version_published_at is null) or
        (version_parent_id is not null and version_kind in ('SNAPSHOT','SUCCESSOR') and version_parent_id<>id
         and (version_kind<>'SNAPSHOT' or is_historical_version))),
      check (not is_historical_version or (availability_status='NOT_FOR_SALE' and accepts_offers is not true)));
    create unique index artwork_single_successor on artworks(version_parent_id) where version_kind='SUCCESSOR';
    create table artwork_version_counters(family_id uuid primary key,last_number integer);
    create table artwork_prints(id uuid,artwork_id uuid,is_active boolean,price numeric);
    create table certificates(artwork_id uuid); create table physical_edition_certificates(artwork_id uuid);
    create table order_items(artwork_id uuid,print_variant_id uuid);
    create table physical_edition_checkout_holds(artwork_id uuid,status text);
    create table artwork_edition_units(artwork_id uuid,status text,order_item_id uuid,certificate_id uuid,physical_certificate_id uuid,reserved_at timestamptz,sold_at timestamptz);
    create function artworks_availability_guard() returns trigger language plpgsql as $$ begin
      if new.ownership_status in ('SOLD','CLAIM_PENDING','CLAIMED','VERIFIED') then new.availability_status:='SOLD'; end if;
      return new; end $$;
    create trigger availability_guard before insert or update on artworks for each row execute function artworks_availability_guard();
    create table auctions(artwork_id uuid,status text); create table artwork_offers(artwork_id uuid,status text);
    create table provenance_events(artwork_id uuid,event_type text,title text,description text,event_date text,
      date_precision text,reference_type text,reference_id text,dedupe_key text,visibility text,metadata jsonb,source text);
    create function record_provenance(uuid,text,text,text,text,text,text,text,text,text,jsonb,text) returns uuid
      language plpgsql as $$ begin
      insert into provenance_events values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12);return gen_random_uuid();end $$;
  `)
  const numbered=await load('20270107_number_historical_artwork_titles.sql')
  for(const name of ['artwork_version_family_root','artwork_version_base_title','numbered_artwork_version_title','set_historical_artwork_version_title']) {
    const re=new RegExp('create function public\\.'+name+'\\([\\s\\S]*?\\$\\$;')
    await db.exec(numbered.match(re)[0])
  }
  await db.exec(`create trigger title_guard before insert or update of title,title_en,is_historical_version,historical_version_number
    on artworks for each row execute function set_historical_artwork_version_title();`)
  const order=await load('20270109_artwork_version_display_order.sql')
  for(const name of ['artwork_historical_version_ids','reorder_artwork_versions']) {
    await db.exec(order.match(new RegExp('create function public\\.'+name+'\\([\\s\\S]*?\\$\\$;'))[0])
  }
  await db.exec(await load('20270111_artwork_version_organization.sql'))
  await db.exec(await load('20270112_artwork_version_editorial_conversion.sql'))
  await db.exec(`
    insert into artworks(id,sku,title,primary_image_url) values('${A}','a','Final A','/a.jpg'),('${D}','d','Final D','/d.jpg');
    insert into artworks(id,sku,title,version_parent_id,version_kind,is_historical_version,version_published_at,version_display_order,primary_image_url)
      values('${B}','b','B','${A}','SNAPSHOT',true,now(),1,'/b.jpg'),
      ('${C}','c','C','${B}','SNAPSHOT',true,now(),2,'/c.jpg'),
      ('${E}','e','E','${D}','SNAPSHOT',true,now(),1,'/e.jpg');
    insert into artwork_prints values('${B}','${B}',true,800);
    insert into order_items values('${B}','${B}');
    insert into provenance_events(artwork_id,event_type,reference_type,reference_id,dedupe_key,visibility,metadata,source,description)
      values('${B}','ARTWORK_VERSION','ARTWORK','${A}','ARTWORK_VERSION:${B}','PUBLIC','{"linked_event_id":"old-event"}','SYSTEM','Original note'),
      ('${C}','ARTWORK_VERSION','ARTWORK','${B}','ARTWORK_VERSION:${C}','PUBLIC','{"linked_event_id":"child-event"}','SYSTEM','Child note');
  `)
})
afterEach(async()=>{await db.close()})

test('branch move preserves descendant links, prints, orders, IDs, historical labels and curated insertion',async()=>{
  const prior=await rows(); const prints=(await db.query('select * from artwork_prints')).rows
  await organize(B,D,'branch',E)
  const after=await rows(); assert.equal(after.find(r=>r.id===B).version_parent_id,D)
  assert.equal(after.find(r=>r.id===C).version_parent_id,B)
  for(const id of [B,C]) for(const key of ['sku','title','primary_image_url','historical_version_number','availability_status','base_price_mxn'])
    assert.equal(after.find(r=>r.id===id)[key],prior.find(r=>r.id===id)[key])
  assert.deepEqual((await db.query('select * from artwork_prints')).rows,prints)
  assert.equal((await db.query('select count(*)::int n from order_items')).rows[0].n,1)
  assert.deepEqual((await db.query('select artwork_historical_version_ids($1) ids',[D])).rows[0].ids,[B,C,E])
  assert.equal((await db.query('select last_number from artwork_version_counters where family_id=$1',[D])).rows[0].last_number,2)
})
test('state-only move reconnects direct children and repairs every changed provenance edge',async()=>{
  await organize(B,D,'state')
  const result=await rows();assert.equal(result.find(r=>r.id===C).version_parent_id,A)
  const events=(await db.query("select * from provenance_events where event_type='ARTWORK_VERSION' order by artwork_id")).rows
  assert.equal(events[0].reference_id,D);assert.equal(events[1].reference_id,A)
  assert.equal(events[0].description,'Original note');assert.equal(events[1].description,'Child note')
  assert.equal(events[1].metadata.previous_linked_event_id,'child-event')
  assert.equal(events[1].metadata.linked_event_id,undefined)
})
test('separating a branch creates a historical non-sale root and keeps its children',async()=>{
  await organize(B,null)
  const result=await rows(); const b=result.find(r=>r.id===B)
  assert.equal(b.version_parent_id,null);assert.equal(b.version_kind,null);assert.equal(b.version_published_at,null)
  assert.equal(b.is_historical_version,true);assert.equal(b.availability_status,'NOT_FOR_SALE')
  assert.equal(result.find(r=>r.id===C).version_parent_id,B)
})
test('cycles are rejected with no partial movement or audit',async()=>{
  const prior=await rows();await assert.rejects(organize(B,C,'branch',null,await snapshot([A,B,C])),/version_cycle/)
  assert.deepEqual(await rows(),prior)
})
test('stale membership or order is rejected before changing any edge',async()=>{
  const expected=await snapshot([A,B,C,D,E]);await db.query('update artworks set version_display_order=9 where id=$1',[C])
  const prior=await rows();await assert.rejects(organize(B,D,'branch',null,expected),/version_order_changed/)
  assert.deepEqual(await rows(),prior)
})
test('a branch containing the final work cannot silently move as a historical branch',async()=>{
  await assert.rejects(organize(A,D),/version_current_conflict/)
})
test('explicit family merge converts only an uncommitted not-for-sale source and retains destination final',async()=>{
  await organize(A,D,'family')
  const result=await rows();assert.equal(result.find(r=>r.id===A).is_historical_version,true)
  assert.equal(result.find(r=>r.id===D).is_historical_version,false)
  assert.equal(result.find(r=>r.id===A).version_parent_id,D)
  assert.equal(result.find(r=>r.id===A).historical_version_number,3)
})
test('reserved, certified and previously ordered originals cannot merge',async()=>{
  for(const sql of ["reserved_order_id='"+actor+"'","certificate_hash='immutable'"]) {
    await db.exec('begin');await db.query('update artworks set '+sql+' where id=$1',[A])
    await assert.rejects(organize(A,D,'family'),/version_commercially_committed/);await db.exec('rollback')
  }
  await db.query('insert into order_items(artwork_id) values($1)',[A])
  await assert.rejects(organize(A,D,'family'),/version_commercially_committed/)
})
test('different authors cannot be connected',async()=>{
  await db.query('update artworks set artist_profile_id=$1 where id=$2',[actor,D])
  await assert.rejects(organize(B,D),/version_artist_mismatch/)
})
test('the service operation requires a real admin actor and is not callable by public or authenticated roles',async()=>{
  await assert.rejects(organize(B,D,'branch',null,null,B),/forbidden/)
  for(const role of ['anon','authenticated']) {
    await db.exec('set role '+role)
    await assert.rejects(db.query('select organize_artwork_versions($1,$2,$3,$4,$5,$6)',[B,D,'branch',null,'[]',actor]),/permission denied/)
    await db.exec('reset role')
  }
})
test('branch enumeration detects descendants without duplicating cyclical input',()=>{
  assert.deepEqual(versionBranchIds([{id:A,version_parent_id:B},{id:B,version_parent_id:A},{id:C,version_parent_id:B}],A).sort(),[A,B,C])
})

for (const [catalog,ownership,availability] of [['OWNED','SOLD','SOLD'],['DRAFT','AVAILABLE','NOT_FOR_SALE'],['AVAILABLE','AVAILABLE','AVAILABLE'],['ARCHIVED','SOLD','SOLD']]) {
  test(`manual ${catalog}/${ownership}/${availability} labels do not block conversion without real commitments`,async()=>{
    await db.query('update artworks set status=$1,ownership_status=$2,availability_status=$3,claim_token=$4,accepts_offers=true,base_price_mxn=1500 where id=$5',[catalog,ownership,availability,'unbound-token',A])
    await db.query('insert into artwork_prints values($1,$1,true,900)',[A])
    await db.query('insert into order_items values($1,$2)',[A,B])
    const prior=await rows(); const prints=(await db.query('select * from artwork_prints')).rows
    const orders=(await db.query('select * from order_items')).rows
    await organize(A,D,'family')
    const result=await rows();const a=result.find(r=>r.id===A)
    assert.equal(a.version_parent_id,D);assert.equal(a.is_historical_version,true)
    assert.equal(a.status,catalog);assert.equal(a.ownership_status,'AVAILABLE')
    assert.equal(a.availability_status,'NOT_FOR_SALE');assert.equal(a.accepts_offers,false);assert.equal(a.claim_token,null)
    for(const key of ['sku','primary_image_url','base_price_mxn']) assert.equal(a[key],prior.find(r=>r.id===A)[key])
    assert.deepEqual(result.find(r=>r.id===D),prior.find(r=>r.id===D))
    assert.deepEqual((await db.query('select * from artwork_prints')).rows,prints)
    assert.deepEqual((await db.query('select * from order_items')).rows,orders)
    const audit=(await db.query("select metadata from provenance_events where event_type='ARTWORK_VERSION_ORGANIZED'")).rows[0].metadata
    assert.equal(audit.previous_catalog_status,catalog);assert.equal(audit.previous_ownership_status,ownership)
    assert.equal(audit.retired_unbound_claim,true);assert.ok(!JSON.stringify(audit).includes('unbound-token'))
  })
}
for (const [label,sql] of [
  ['owner',`update artworks set current_owner_id='${actor}' where id='${A}'`],
  ['pending owner',`update artworks set pending_owner_id='${actor}' where id='${A}'`],
  ['claim group',`update artworks set pending_claim_group_id='${actor}' where id='${A}'`],
  ['claim process',`update artworks set pending_claim_source='DETAIL_CLAIM' where id='${A}'`],
  ['original order',`insert into order_items(artwork_id) values('${A}')`],
  ['certificate',`insert into certificates values('${A}')`],
  ['physical certificate',`insert into physical_edition_certificates values('${A}')`],
  ['active hold',`insert into physical_edition_checkout_holds values('${A}','HELD')`],
  ['paid hold',`insert into physical_edition_checkout_holds values('${A}','PAID')`],
  ['edition unit',`insert into artwork_edition_units(artwork_id,status,sold_at) values('${A}','SOLD',now())`],
  ['auction',`insert into auctions values('${A}','LIVE')`],
  ['accepted offer',`insert into artwork_offers values('${A}','ACCEPTED')`],
]) test(`real ${label} commitment blocks current-to-historical conversion atomically`,async()=>{
  await db.exec(sql);const prior=await rows();const events=(await db.query('select * from provenance_events')).rows
  await assert.rejects(organize(A,D,'family'),/version_commercially_committed/)
  assert.deepEqual(await rows(),prior);assert.deepEqual((await db.query('select * from provenance_events')).rows,events)
})
test('limited physical editions are not treated as a single piece',async()=>{
  await db.query("update artworks set physical_edition_type='LIMITED_EDITION' where id=$1",[A])
  await assert.rejects(organize(A,D,'family'),/version_edition_configuration/)
})
test('expired holds and draft offers do not represent a committed sale',async()=>{
  await db.query("insert into physical_edition_checkout_holds values($1,'EXPIRED')",[A])
  await db.query("insert into artwork_offers values($1,'PENDING')",[A])
  await organize(A,D,'family');assert.equal((await rows()).find(r=>r.id===A).is_historical_version,true)
})
test('private organization blocker is not callable by anonymous or ordinary signed-in users',async()=>{
  for(const role of ['anon','authenticated']) {
    await db.exec('set role '+role)
    await assert.rejects(db.query('select artwork_version_organization_blocker($1)',[A]),/permission denied/)
    await db.exec('reset role')
  }
})
