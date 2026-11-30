import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { isHomeEligible } from './homeSeries.js'
import { isArtworkPurchasable } from './artworkStatus.js'

const root = '10000000-0000-0000-0000-000000000001'
const older = '10000000-0000-0000-0000-000000000002'
const next = '10000000-0000-0000-0000-000000000003'
const latest = '10000000-0000-0000-0000-000000000004'
const sold = '10000000-0000-0000-0000-000000000005'
const denied = '10000000-0000-0000-0000-000000000006'
const event = '10000000-0000-0000-0000-000000000007'
const privateSeries = '10000000-0000-0000-0000-000000000008'
const withoutNote = '10000000-0000-0000-0000-000000000009'
const urbanRelic = '20000000-0000-0000-0000-000000000001'
const urbanRelicOlder = '20000000-0000-0000-0000-000000000002'
const urbanRelicNested = '20000000-0000-0000-0000-000000000003'
const urbanRelicNew = '20000000-0000-0000-0000-000000000004'
let db

const create = (parent, id, kind, image = null, linked = null, note = 'Stage note') => db.query(
  'select create_artwork_version($1,$2,$3,$4,$5,$6,$7) as version',
  [parent, id, kind, 'Version test', image, note, linked],
)
const publish = (id, sale) => db.query('select publish_artwork_version($1,$2) as version', [id, sale])
const record = id => db.query('select * from artworks where id=$1', [id]).then(r => r.rows[0])
const family = id => db.query('select * from public_artwork_versions($1)', [id]).then(r => r.rows)

before(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create type artwork_status as enum ('AVAILABLE','DRAFT','OWNED');
    create type availability_status as enum ('AVAILABLE','RESERVED','SOLD','NOT_FOR_SALE');
    create table series(id uuid primary key, title text, editorial_status text, auto_launch boolean, launch_date timestamptz);
    create table artworks (
      id uuid primary key, sku varchar(24) unique, title text, title_en text, series text, series_id uuid, artist_profile_id uuid,
      medium text, medium_en text, year integer, dimensions text, description text, description_en text,
      primary_image_url text, base_price_mxn numeric, calculated_price_mxn numeric, status artwork_status default 'AVAILABLE',
      availability_status availability_status not null default 'AVAILABLE', ownership_status text default 'AVAILABLE',
      featured boolean, allows_prints boolean default false, accepts_offers boolean default false,
      physical_edition_type text default 'UNIQUE', current_owner_id uuid, pending_owner_id uuid, reserved_order_id uuid,
      certificate_hash text, certificate_issued_at timestamptz, claim_token text, price_display_mode text default 'SHOW_PRICE',
      created_at timestamptz not null, updated_at timestamptz
    );
    create table artwork_prints (artwork_id uuid, is_active boolean, is_available boolean, price numeric);
    create table auctions (artwork_id uuid, status text, payment_status text);
    create table artwork_offers (artwork_id uuid, status text, payment_status text);
    create table provenance_events (
      id uuid primary key default gen_random_uuid(), artwork_id uuid, event_type text, title text,
      description text not null default '', event_date text, date_precision text, reference_type text,
      reference_id text, dedupe_key text, visibility text, metadata jsonb, source text
    );
    create unique index provenance_events_dedupe on provenance_events(dedupe_key) where dedupe_key is not null;
    grant select on artworks, artwork_prints, series to anon, authenticated;
    insert into series values ('${privateSeries}','private','archived',false,null);
    insert into artworks(id,sku,title,primary_image_url,allows_prints,accepts_offers,claim_token,created_at)
      values ('${root}','root','Original','/original.jpg',true,true,'existing',now());
    insert into artworks(id,sku,title,primary_image_url,availability_status,ownership_status,certificate_hash,created_at)
      values ('${sold}','sold','Sold original','/sold.jpg','SOLD','SOLD','original-certificate',now());
    insert into artwork_prints values ('${root}',true,true,900);
    insert into provenance_events(id,artwork_id,event_type,visibility) values ('${event}','${root}','RESTORATION','ADMIN_ONLY');
  `)
  const load = file => readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8')
  const provenance = await load('20261017_provenance_history.sql')
  await db.exec(provenance.slice(provenance.indexOf('create or replace function public.record_provenance('),
    provenance.indexOf('-- Descripción de creación')))
  for (const file of ['20261026_active_series_discovery.sql', '20261123_artwork_versions.sql']) {
    await db.exec(await load(file))
  }
  await assert.rejects(create(root, withoutNote, 'SNAPSHOT', null, null, null), { code: '22001' })
  await db.exec(await load('20261124_artwork_version_save_compatibility.sql'))
  await db.exec(await load('20261127_historical_print_discovery.sql'))
  await db.query(`insert into artworks(id,sku,title,title_en,primary_image_url,created_at)
    values ($1,'urban-relic','Urban Relic No 01','Urban Relic No 01','/relic.jpg',now())`, [urbanRelic])
  await db.query('select create_artwork_version($1,$2,$3,$4,null,null,null)', [
    urbanRelic, urbanRelicOlder, 'SNAPSHOT',
    'Urban Relic No 01 ·&#x20;\n\n# · earlier version · earlier version · earlier version · earlier version',
  ])
  await db.query("update artworks set title_en='Urban Relic No 01 · previous version' where id=$1", [urbanRelicOlder])
  await db.query('select create_artwork_version($1,$2,$3,$4,null,null,null)', [
    urbanRelicOlder, urbanRelicNested, 'SNAPSHOT', 'Urban Relic No 01 · versión anterior',
  ])
  await db.exec(await load('20270107_number_historical_artwork_titles.sql'))
  await db.exec(await load('20270109_artwork_version_display_order.sql'))
})
after(async () => { await db?.close() })

test('historical titles are numbered across a family, including legacy nested snapshots', async () => {
  assert.equal((await record(urbanRelic)).title, 'Urban Relic No 01')
  const olderVersion = await record(urbanRelicOlder)
  assert.equal(olderVersion.title, 'Urban Relic No 01 · V01')
  assert.equal(olderVersion.title_en, 'Urban Relic No 01 · V01')
  assert.equal((await record(urbanRelicNested)).title, 'Urban Relic No 01 · V02')
  const args = [urbanRelicOlder, urbanRelicNew, 'SNAPSHOT', olderVersion.title]
  await db.query('select create_artwork_version($1,$2,$3,$4,null,null,null)', args)
  await db.query('select create_artwork_version($1,$2,$3,$4,null,null,null)', args)
  assert.equal((await record(urbanRelicNew)).title_en, 'Urban Relic No 01 · V03')
  assert.equal((await family(urbanRelic)).find(row => row.id === urbanRelicNew).title, 'Urban Relic No 01 · V03')
  await db.query("update artworks set title='Urban Relic study' where id=$1", [urbanRelicNew])
  assert.equal((await record(urbanRelicNew)).title, 'Urban Relic study · V03')
})

test('historical snapshot reuses a saved photo, links to private provenance without publishing its metadata and leaves prints and original in place', async () => {
  await create(root, older, 'SNAPSHOT', null, event)
  await create(root, older, 'SNAPSHOT', null, event)
  const snapshot = await record(older)
  assert.equal(snapshot.version_parent_id, root)
  assert.equal(snapshot.primary_image_url, '/original.jpg')
  assert.equal(snapshot.is_historical_version, true)
  assert.equal(snapshot.title, 'Version test · V01')
  assert.equal(snapshot.claim_token, null)
  assert.equal(snapshot.allows_prints, false)
  assert.equal(isHomeEligible(snapshot, []), false)
  assert.equal(isArtworkPurchasable(snapshot), false)
  assert.equal(isArtworkPurchasable(await record(root)), true)
  assert.equal((await record(root)).allows_prints, true)
  assert.deepEqual((await db.query('select metadata,visibility from provenance_events where artwork_id=$1', [older])).rows,
    [{ metadata: { linked_event_id: event }, visibility: 'PUBLIC' }])
  assert.equal((await family(root)).length, 2)
})

test('a successor stays private and publication is atomic, preserves original prints and updates discovery', async () => {
  await create(root, next, 'SUCCESSOR', '/successor.jpg')
  assert.equal((await record(next)).status, 'DRAFT')
  assert.deepEqual(await family(next), [])
  await assert.rejects(create(root, denied, 'SUCCESSOR', '/duplicate.jpg'), /duplicate key/)
  await assert.rejects(db.query("update artworks set status='AVAILABLE' where id=$1", [next]), /artwork_version_sale_guard/)
  await assert.rejects(publish(next, true), /version_price_required/)
  assert.equal((await record(root)).is_historical_version, false)
  await db.query("insert into artwork_offers values ($1,'ACCEPTED','PENDING')", [root])
  await assert.rejects(publish(next, false), /version_predecessor_locked/)
  await db.query("delete from artwork_offers where artwork_id=$1", [root])
  await db.query('update artworks set base_price_mxn=1000, calculated_price_mxn=1000 where id=$1', [next])
  await publish(next, true)
  await publish(next, true)
  assert.equal(isArtworkPurchasable(await record(root)), false)
  assert.equal(isArtworkPurchasable(await record(next)), true)
  assert.equal((await record(root)).accepts_offers, false)
  assert.equal((await record(root)).claim_token, 'existing')
  assert.equal((await record(root)).title, 'Original · V02')
  assert.equal((await record(next)).title, 'Version test')
  const projected = await family(next)
  assert.equal(projected[0].id, next)
  assert.equal(projected.find(row => row.id === root).allows_prints, true)
  assert.equal(projected.find(row => row.id === older).allows_prints, false)
})

test('hierarchy returns earlier generations while a sold original remains untouched', async () => {
  await create(next, latest, 'SUCCESSOR', '/latest.jpg')
  await publish(latest, false)
  await create(root, next, 'SUCCESSOR', '/successor.jpg')
  const projected = await family(latest)
  assert.deepEqual(projected.map(row => row.id).sort(), [root, older, next, latest].sort())
  assert.equal(projected[0].id, latest)
  assert.equal(projected.filter(row => !row.is_historical_version).length, 1)
  assert.equal((await record(latest)).availability_status, 'NOT_FOR_SALE')
  await assert.rejects(db.query("update artworks set version_parent_id=$1 where id=$2", [latest, older]), /use_artwork_version_workflow/)
  await create(sold, denied, 'SUCCESSOR', '/unsold-copy.jpg')
  await assert.rejects(publish(denied, false), /version_predecessor_locked/)
  assert.equal((await record(sold)).certificate_hash, 'original-certificate')
  await db.query('update artworks set series_id=$1 where id=$2', [privateSeries, latest])
  assert.deepEqual(await family(root), [])
})

test('public role can read only the public family and cannot execute mutations', async () => {
  await db.exec('set role anon')
  try {
    await assert.rejects(publish(next, false), /permission denied/)
    assert.deepEqual(await family(denied), [])
  } finally {
    await db.exec('reset role')
  }
})


test('snapshot saves with a bounded SKU, required timestamps and no provenance note', async () => {
  await create(root, withoutNote, 'SNAPSHOT', null, null, null)
  await create(root, withoutNote, 'SNAPSHOT', null, null, null)
  const snapshot = await record(withoutNote)
  assert.match(snapshot.sku, /^ver-[0-9a-f]{16}$/)
  assert.ok(snapshot.created_at)
  assert.equal(snapshot.primary_image_url, '/original.jpg')
  assert.equal(snapshot.claim_token, null)
  assert.deepEqual((await db.query('select description,source from provenance_events where artwork_id=$1', [withoutNote])).rows,
    [{ description: '', source: 'SYSTEM' }])
})

test('public print lookup respects the version family, explicit opt-in, public RLS and Series visibility', async () => {
  // Earlier tests left the current version in a private Series.
  const lookup = ids => db.query('select * from public_print_artworks($1::uuid[])', [ids]).then(r => r.rows)
  const asVisitor = async ids => {
    await db.exec('set role anon')
    try { return await lookup(ids) } finally { await db.exec('reset role') }
  }
  const privateArt = '10000000-0000-0000-0000-000000000010'
  await db.query("insert into artworks(id,sku,title,allows_prints,created_at) values ($1,'private','Private',true,now())", [privateArt])
  await db.exec(`alter table artworks enable row level security;
    create policy fixture_public_art on artworks for select to anon using (id <> '${privateArt}');
    grant select on artworks_discoverable to anon;`)

  assert.deepEqual(await asVisitor([root, latest, privateArt]), [])
  await db.query('update artworks set series_id=null where id=$1', [latest])
  await db.query('update artworks set allows_prints=true where id=any($1::uuid[])', [[latest, sold, denied]])
  assert.deepEqual(await asVisitor([older, denied, privateArt]), [])

  await db.query('insert into artwork_prints values ($1,false,true,1200)', [older])
  await assert.rejects(db.query('update artwork_prints set is_active=true where artwork_id=$1', [older]), /print_parent_disabled/)
  await assert.rejects(db.query('insert into artwork_prints values ($1,true,true,1200)', [older]), /print_parent_disabled/)
  const before = await record(older)
  await db.query('update artworks set allows_prints=true where id=$1', [older])
  await db.query('update artwork_prints set is_active=true where artwork_id=$1', [older])
  const after = await record(older)
  assert.deepEqual(after, { ...before, allows_prints: true })
  assert.equal(isArtworkPurchasable(after), false)
  assert.equal(isHomeEligible(after, []), false)
  assert.equal((await asVisitor([older]))[0].sku, after.sku)

  // A preexisting active print is hidden while prints are disabled, and reappears
  // with the same artwork/variant association when the opt-in is restored.
  await db.query('update artworks set allows_prints=false where id=$1', [root])
  assert.deepEqual(await asVisitor([root]), [])
  await db.query('update artworks set allows_prints=true where id=$1', [root])
  const parents = await asVisitor([root, older, latest, sold, denied, privateArt])
  assert.deepEqual(parents.map(a => a.id).sort(), [root, older, latest, sold].sort())
  assert.equal(isArtworkPurchasable(await record(sold)), false)
  assert.equal((await db.query('select count(*)::int from artwork_prints where artwork_id=$1 and is_active', [root])).rows[0].count, 1)
})

test('assigning an earlier photo at a chosen position is atomic and retries retain later reordering', async () => {
  const rootId = '77777777-0000-0000-0000-000000000001'
  const firstId = '77777777-0000-0000-0000-000000000002'
  const secondId = '77777777-0000-0000-0000-000000000003'
  const image = '/second-stage.jpg'
  await db.query(`insert into artworks(id,sku,title,primary_image_url,created_at)
    values ($1,'order-test','Order test','/order-test.jpg',now())`, [rootId])
  await create(rootId, firstId, 'SNAPSHOT')
  const assign = before => db.query('select create_positioned_artwork_snapshot($1,$2,$3,$4,null,null,$5)', [
    rootId, secondId, 'Second stage', image, before,
  ])
  await assert.rejects(assign(urbanRelicOlder), /version_order_changed/)
  assert.equal(await record(secondId), undefined)
  await assign(firstId)
  assert.deepEqual((await family(rootId)).map(row=>row.id), [rootId, secondId, firstId])
  assert.equal((await record(secondId)).primary_image_url, image)
  assert.equal((await record(secondId)).title, 'Second stage · V02')
  const reorder = (expected, ordered) => db.query('select reorder_artwork_versions($1,$2,$3)', [rootId, expected, ordered])
  await assert.rejects(reorder([secondId, firstId], [urbanRelicOlder, secondId]), /invalid_version_order/)
  await reorder([secondId, firstId], [firstId, secondId])
  await assign(firstId)
  assert.deepEqual((await family(rootId)).map(row=>row.id), [rootId, firstId, secondId])
  await assert.rejects(reorder([secondId, firstId], [secondId, firstId]), /version_order_changed/)
  await db.exec('set role anon')
  try {
    assert.deepEqual((await family(rootId)).map(row=>row.id), [rootId, firstId, secondId])
    await assert.rejects(reorder([firstId, secondId], [secondId, firstId]), { code: '42501' })
  } finally {
    await db.exec('reset role')
  }
})
