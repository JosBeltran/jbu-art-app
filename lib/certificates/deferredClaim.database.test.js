import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {issueCertificate} from './issueCertificate.server.js'
import {verifyCertificateData} from './integrity.server.js'
import test from 'node:test'

test('English deferred certificate keeps its identity through one private claim',async t=>{
const p=new PGlite()
t.after(()=>p.close())
const art={id:randomUUID(),sku:'TEST-1',title:'Obra',title_en:'Test',year:2026,artist_profile_id:randomUUID(),artist_profile:{full_name:'Test Artist'},medium_en:'Acrylic',technique_en:'Cubist'}
const schema=readFileSync('supabase/migrations/20261028_certificates.sql','utf8').split('create table if not exists public.certificates (')[1].split(/\r?\n\);/)[0]
await p.exec(`create role anon;create role authenticated;create role service_role;
create table profiles(id uuid primary key,full_name text);
create table artworks(id uuid primary key,sku text,title text,title_en text,medium_en text,technique_en text,year int,artist_profile_id uuid,ownership_status text default 'SOLD',availability_status text default 'SOLD',physical_edition_type text default 'UNIQUE',claim_token text,pending_owner_id uuid,current_owner_id uuid,pending_claim_source text,pending_claim_group_id uuid,updated_at timestamptz,certificate_hash text,certificate_number text,certificate_issued_at timestamptz);
create table certificates(${schema});
alter table certificates add claim_source text,add claim_group_id uuid,add order_id uuid,add order_item_id uuid,add owner_name_snapshot text,add owner_email_snapshot text,add previous_certificate_id uuid,add revision_reason text;
create table provenance_events(metadata jsonb,dedupe_key text);
create function record_provenance(uuid,text,text,text,text,text,text,text,text,text,jsonb,text) returns void language sql as $$ select $$;`)
await p.exec(readFileSync('supabase/migrations/20270303_certificate_deferred_claim.sql','utf8'))
await p.exec(readFileSync('supabase/migrations/20270304_reissue_deferred_certificate.sql','utf8'))
const owner=randomUUID(),admin=randomUUID()
await p.query("insert into profiles values($1,'Test Artist'),($2,'Buyer'),($3,'Admin')",[art.artist_profile_id,owner,admin])
await p.query("insert into artworks(id,sku,title,title_en,medium_en,technique_en,year,artist_profile_id) values($1,'TEST-1','Obra','Test','Acrylic','Cubist',2026,$2)",[art.id,art.artist_profile_id])
const db={
 from(table){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:table==='artworks'?art:(await p.query('select * from certificates where status=\'ISSUED\'')).rows[0]})}},
 async rpc(name,args){const params=Object.values(args);return {data:(await p.query('select '+name+'('+params.map((_,i)=>'$'+(i+1)).join(',')+') result',params)).rows[0].result}}
}
const opts={db,artworkId:art.id,generatePdf:async({certificate})=>certificate}
const issue=()=>issueCertificate({...opts,source:'ADMIN_MANUAL',pdfLocale:'en',deferredClaim:true})
const first=await issue()
assert.equal(first.certificate.title,'Test')
assert.equal(first.certificate.medium,'Acrylic')
assert.equal(first.certificate.pdf_locale,'en')
assert(verifyCertificateData(first.certificate))
assert.equal((await issue()).claimCode,undefined)
const second=await issueCertificate({...opts,source:'ADMIN_MANUAL',pdfLocale:'en',deferredClaim:true,reissue:true,
  expectedPreviousId:first.certificate.id,confirmOverride:true,reason:'Brand correction'})
assert.equal(second.certificate.version,2)
assert.equal(second.claimCode,undefined)
assert(verifyCertificateData(second.certificate))
assert.equal((await p.query("select count(*) from certificates where status='SUPERSEDED'")).rows[0].count,1)
const claim=code=>p.query('select request_certificate_claim($1,$2,$3)',[art.id,owner,createHash('sha256').update(code).digest('hex')])
await assert.rejects(claim('wrong'),/claim_unavailable/)
await assert.rejects(p.query('update artworks set pending_owner_id=$1',[owner]),/claim_unavailable/)
await claim(first.claimCode)
await assert.rejects(claim(first.claimCode),/claim_unavailable/)
const result=await issueCertificate({...opts,adminId:admin,ownerId:owner})
assert.equal(result.certificate.id,second.certificate.id)
assert.equal((await p.query('select current_owner_id from artworks')).rows[0].current_owner_id,owner)
})
