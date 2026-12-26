begin;
alter table public.certificates
  add column pdf_locale text not null default 'es' check (pdf_locale in ('es','en')),
  add column deferred_claim boolean not null default false;

create function public.guard_certificate_presentation() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if (new.pdf_locale,new.deferred_claim) is distinct from (old.pdf_locale,old.deferred_claim) then
    raise exception 'immutable_certificate_presentation';
  end if;
  return new;
end $$;
create trigger guard_certificate_presentation before update of pdf_locale,deferred_claim
on public.certificates for each row execute function public.guard_certificate_presentation();

-- Keep even the digest separate from publicly readable artwork columns.
create table public.certificate_claim_keys (
  certificate_id uuid primary key references public.certificates(id),
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  requested_by uuid references public.profiles(id),
  approved_at timestamptz
);
alter table public.certificate_claim_keys enable row level security;
revoke all on public.certificate_claim_keys from public,anon,authenticated,service_role;

create function public.request_certificate_claim(_artwork uuid,_user uuid,_digest text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare a artworks%rowtype; cid uuid;
begin
  select * into a from artworks where id=_artwork for update;
  select id into cid from certificates where artwork_id=_artwork and status='ISSUED' and deferred_claim for update;
  if cid is null then return false; end if;
  if _user is null or a.ownership_status::text is distinct from 'SOLD' or a.pending_owner_id is not null
     or a.current_owner_id is not null then raise exception 'claim_unavailable'; end if;
  update certificate_claim_keys set requested_by=_user
    where certificate_id=cid and digest=_digest and requested_by is null and approved_at is null;
  if not found then raise exception 'claim_unavailable'; end if;
  update artworks set pending_owner_id=_user, ownership_status='CLAIM_PENDING',
    pending_claim_source='DETAIL_CLAIM',updated_at=now() where id=_artwork;
  return true;
end $$;
revoke all on function public.request_certificate_claim(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.request_certificate_claim(uuid,uuid,text) to service_role;

create or replace function public.issue_certificate_v2(
  _artwork_id uuid, _owner_id uuid, _issued_by uuid, _certificate_number text,
  _issued_at timestamptz, _data_hash text, _snapshot jsonb, _source text,
  _trace jsonb default '{}'::jsonb, _confirm_override boolean default false, _reissue boolean default false
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.artworks%rowtype; existing public.certificates%rowtype; created public.certificates%rowtype;
  artist_name text; has_existing boolean; owner_name text; owner_email text; next_version integer;
  deferred boolean := coalesce(_trace->>'claim_digest','') <> '';
  english boolean := coalesce(_trace->>'pdf_locale','es')='en';
begin
  if _source not in ('DETAIL_CLAIM','BATCH_CLAIM','ADMIN_MANUAL') then
    raise exception 'invalid_source' using errcode = '22023';
  end if;
  owner_name := nullif(btrim(_trace->>'owner_name'), '');
  owner_email := lower(nullif(btrim(_trace->>'owner_email'), ''));

  select * into a from public.artworks where id = _artwork_id for update;
  if not found then raise exception 'artwork_not_found' using errcode = 'P0002'; end if;

  select * into existing from public.certificates where artwork_id = _artwork_id and status = 'ISSUED' for update;
  has_existing := found;

  if (_trace->>'expected_previous_id') is not null and not _reissue and _source='DETAIL_CLAIM'
     and (not has_existing or not existing.deferred_claim or existing.id::text is distinct from _trace->>'expected_previous_id') then
    raise exception 'owner_mismatch';
  end if;
  if has_existing and existing.deferred_claim and not _reissue and _source='DETAIL_CLAIM' then
    if _owner_id is null or _issued_by is null or a.pending_owner_id is distinct from _owner_id
       or a.current_owner_id is not null or a.ownership_status::text is distinct from 'CLAIM_PENDING' then
      raise exception 'owner_mismatch';
    end if;
    update public.certificate_claim_keys set approved_at=now()
      where certificate_id=existing.id and requested_by=_owner_id and approved_at is null;
    if not found then raise exception 'owner_mismatch'; end if;
    update public.artworks set current_owner_id=_owner_id,pending_owner_id=null,ownership_status='VERIFIED',
      pending_claim_source=null,pending_claim_group_id=null where id=_artwork_id;
    perform public.record_provenance(_artwork_id,'CLAIM_APPROVED','Ownership claim approved',
      'The collector claim was reviewed and approved by Estudio JBU.',to_char(now(),'YYYY-MM-DD'),'DAY',
      'CERTIFICATE',existing.id::text,'CLAIM_APPROVED:' || existing.id,'PRIVATE',
      jsonb_build_object('approved_by',_issued_by),'SYSTEM');
    return jsonb_build_object('created',false,'certificate',to_jsonb(existing));
  end if;
  if deferred and (_source<>'ADMIN_MANUAL' or _reissue or _owner_id is not null
      or owner_name is not null or owner_email is not null or a.current_owner_id is not null
      or a.pending_owner_id is not null or a.claim_token is not null or a.ownership_status::text is distinct from 'SOLD'
      or a.availability_status::text is distinct from 'SOLD' or a.physical_edition_type::text is distinct from 'UNIQUE') then
    raise exception 'artwork_not_claimable';
  end if;
  if has_existing and not _reissue then
    -- Idempotente: reintentos, doble clic o la misma asignación devuelven el certificado vigente.
    if _source <> 'ADMIN_MANUAL'
       or (existing.owner_id is not distinct from _owner_id
           and (existing.owner_id is not null or lower(existing.owner_email_snapshot) is not distinct from owner_email)) then
      return jsonb_build_object('created', false, 'certificate', to_jsonb(existing));
    end if;
    raise exception 'active_certificate_exists' using errcode = '22023';
  end if;
  if _reissue then
    if _source <> 'ADMIN_MANUAL' then raise exception 'invalid_source' using errcode = '22023'; end if;
    if not has_existing then raise exception 'no_active_certificate' using errcode = '22023'; end if;
    -- Doble envío de una reemisión: la versión esperada ya fue reemplazada.
    if (_trace->>'expected_previous_id') is distinct from existing.id::text then
      return jsonb_build_object('created', false, 'certificate', to_jsonb(existing));
    end if;
    if not _confirm_override then raise exception 'confirmation_required' using errcode = '22023'; end if;
  end if;

  artist_name := null;
  if a.artist_profile_id is not null then
    select nullif(btrim(full_name),'') into artist_name from public.profiles where id = a.artist_profile_id for share;
    if artist_name is null then raise exception 'artist_profile_name_missing' using errcode = '22023'; end if;
  end if;

  if _source in ('DETAIL_CLAIM','BATCH_CLAIM') then
    if _owner_id is null or _owner_id is distinct from coalesce(a.pending_owner_id, a.current_owner_id) then
      raise exception 'owner_mismatch' using errcode = '22023';
    end if;
    if a.ownership_status::text not in ('CLAIM_PENDING','CLAIMED','SOLD','VERIFIED') then
      raise exception 'artwork_not_claimable' using errcode = '22023';
    end if;
  else
    if not deferred and _owner_id is null and (owner_name is null or owner_email is null) then
      raise exception 'owner_required' using errcode = '22023';
    end if;
    if coalesce(to_jsonb(a)->>'availability_status', '') in ('AVAILABLE','RESERVED') then
      raise exception 'artwork_still_for_sale' using errcode = '22023';
    end if;
    if not _confirm_override and (
         (a.current_owner_id is not null and a.current_owner_id is distinct from _owner_id)
      or (a.pending_owner_id is not null and a.pending_owner_id is distinct from _owner_id)) then
      raise exception 'ownership_conflict' using errcode = '22023';
    end if;
  end if;

  if (_snapshot->>'sku', _snapshot->>'title', _snapshot->>'artist', _snapshot->>'year', _snapshot->>'medium',
      _snapshot->>'technique', _snapshot->>'dimensions', _snapshot->>'edition', _snapshot->>'edition_type')
     is distinct from
     (nullif(btrim(a.sku::text),''), coalesce(case when english then nullif(btrim(a.title_en),'') end,nullif(btrim(a.title::text),'')), artist_name,
      nullif(btrim(to_jsonb(a)->>'year'),''), case when english then nullif(btrim(a.medium_en),'') else nullif(btrim(to_jsonb(a)->>'medium'),'') end,
      case when english then nullif(btrim(a.technique_en),'') else nullif(btrim(to_jsonb(a)->>'technique'),'') end, nullif(btrim(to_jsonb(a)->>'dimensions'),''),
      nullif(btrim(to_jsonb(a)->>'edition'),''), nullif(btrim(to_jsonb(a)->>'edition_type'),'')) then
    raise exception 'snapshot_stale' using errcode = '40001';
  end if;

  if has_existing then
    update public.certificates set status = 'SUPERSEDED' where id = existing.id;
  end if;
  next_version := coalesce((select max(version) from public.certificates where artwork_id = _artwork_id), 0) + 1;

  insert into public.certificates(artwork_id, owner_id, certificate_number, sku, title, artist, year, medium,
    technique, dimensions, edition, edition_type, primary_image_url, issued_at, data_hash, legacy_hash,
    version, source, issued_by, claim_source, claim_group_id, order_id, order_item_id,
    owner_name_snapshot, owner_email_snapshot, previous_certificate_id, revision_reason,pdf_locale,deferred_claim)
  values (_artwork_id, _owner_id, _certificate_number, _snapshot->>'sku', _snapshot->>'title', _snapshot->>'artist',
    _snapshot->>'year', _snapshot->>'medium', _snapshot->>'technique', _snapshot->>'dimensions',
    _snapshot->>'edition', _snapshot->>'edition_type', _snapshot->>'primary_image_url', _issued_at, _data_hash,
    case when has_existing then null else a.certificate_hash end,
    next_version, 'APPROVAL', _issued_by, _source,
    nullif(_trace->>'claim_group_id','')::uuid, nullif(_trace->>'order_id','')::uuid, nullif(_trace->>'order_item_id','')::uuid,
    owner_name, owner_email, case when has_existing then existing.id end, nullif(btrim(_trace->>'reason'),''),case when english then 'en' else 'es' end,deferred)
  returning * into created;

  -- Compatibilidad con la UI actual. La disponibilidad de venta NO se modifica.
  update public.artworks set current_owner_id = _owner_id, pending_owner_id = null, ownership_status = case when deferred then a.ownership_status else 'VERIFIED' end,
    certificate_number = _certificate_number, certificate_hash = _data_hash, certificate_issued_at = _issued_at,
    pending_claim_source = null, pending_claim_group_id = null
  where id = _artwork_id;

  -- CERTIFICATE_ISSUED lo registra el trigger existente (dedupe por hash); se enlaza al certificado.
  update public.provenance_events
     set metadata = coalesce(metadata,'{}'::jsonb) || jsonb_build_object('certificate_id', created.id,
       'certificate_number', created.certificate_number, 'issued_at', created.issued_at, 'data_hash', created.data_hash,
       'version', created.version, 'claim_source', created.claim_source, 'claim_group_id', created.claim_group_id)
   where dedupe_key = 'CERTIFICATE_ISSUED:' || _artwork_id || ':' || _data_hash;

  if deferred then
    insert into public.certificate_claim_keys(certificate_id,digest) values(created.id,_trace->>'claim_digest');
  elsif _source in ('DETAIL_CLAIM','BATCH_CLAIM') then
    perform public.record_provenance(_artwork_id, 'CLAIM_APPROVED', 'Ownership claim approved',
      'The collector claim was reviewed and approved by Estudio JBU.', to_char(_issued_at, 'YYYY-MM-DD'), 'DAY',
      'CERTIFICATE', created.id::text, 'CLAIM_APPROVED:' || created.id, 'PRIVATE',
      jsonb_build_object('claim_source', _source, 'claim_group_id', created.claim_group_id), 'SYSTEM');
  else
    perform public.record_provenance(_artwork_id, 'OWNERSHIP_ASSIGNED_MANUALLY', 'Ownership assigned by Estudio JBU',
      'Estudio JBU validated the collector and registered ownership.', to_char(_issued_at, 'YYYY-MM-DD'), 'DAY',
      'CERTIFICATE', created.id::text, 'OWNERSHIP_ASSIGNED_MANUALLY:' || created.id, 'PRIVATE',
      jsonb_build_object('issued_by', _issued_by, 'override', _confirm_override), 'SYSTEM');
  end if;
  if has_existing then
    perform public.record_provenance(_artwork_id, 'CERTIFICATE_REISSUED', 'Certificate reissued as a new version',
      'A formal correction was issued; the previous version remains on record.', to_char(_issued_at, 'YYYY-MM-DD'), 'DAY',
      'CERTIFICATE', created.id::text, 'CERTIFICATE_REISSUED:' || created.id, 'PUBLIC',
      jsonb_build_object('version', created.version, 'previous_certificate_id', existing.id), 'SYSTEM');
  end if;

  return jsonb_build_object('created', true, 'certificate', to_jsonb(created));
end $$;
revoke all on function public.issue_certificate_v2(uuid, uuid, uuid, text, timestamptz, text, jsonb, text, jsonb, boolean, boolean) from public, anon, authenticated;
grant execute on function public.issue_certificate_v2(uuid, uuid, uuid, text, timestamptz, text, jsonb, text, jsonb, boolean, boolean) to service_role;

-- Older clients and manual claims cannot bypass the private key check.
create function public.guard_deferred_claim() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if new.pending_owner_id is not null and new.pending_owner_id is distinct from old.pending_owner_id
     and exists(select 1 from public.certificates c where c.artwork_id=new.id and c.status='ISSUED' and c.deferred_claim
       and not exists(select 1 from public.certificate_claim_keys k where k.certificate_id=c.id
         and k.requested_by=new.pending_owner_id and k.approved_at is null)) then
    raise exception 'claim_unavailable';
  end if;
  return new;
end $$;
create trigger guard_deferred_claim before update of pending_owner_id on public.artworks
for each row execute function public.guard_deferred_claim();
notify pgrst,'reload schema';
commit;
