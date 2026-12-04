-- Plataforma multi-artista — Fase 1: identidad, solicitud de alta y autorización.
-- ADITIVA: no borra políticas, columnas ni datos existentes. Las reglas de
-- Row Level Security de artworks/products viven en producción (no están
-- versionadas), así que aquí solo se AÑADEN políticas de artista; RLS es
-- permisivo, por lo que una política nueva únicamente amplía el acceso.
--
-- Aplicar DESPUÉS de 20270109_artwork_version_display_order.sql.
-- Ejecutar antes el bloque de auditoría del final (solo lectura).
--
-- Orden obligatorio: primero las columnas y tablas que las funciones de
-- autorización consultan, después las funciones y al final las políticas,
-- porque CREATE FUNCTION y CREATE POLICY validan su expresión al crearse.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Rol de artista. Los roles siguen en la tabla separada user_roles
--    (nunca en profiles). ALTER TYPE ADD VALUE no puede usarse dentro de la
--    misma transacción que inserta el valor, por eso va suelto, antes del begin.
-- ─────────────────────────────────────────────────────────────────────────────
alter type public.app_role add value if not exists 'artist';

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Normalizador de slug sin dependencias externas (unaccent no se asume).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.normalize_artist_slug(_raw text)
returns text
language sql
immutable
set search_path = public
as $$
  select nullif(
    btrim(
      regexp_replace(
        translate(
          lower(coalesce(_raw, '')),
          'áéíóúüñàèìòùäëïöüãõçâêîôû',
          'aeiounaeiouaoucaeiou'
        ),
        '[^a-z0-9]+', '-', 'g'
      ),
      '-'
    ),
    ''
  )
$$;

revoke all on function public.normalize_artist_slug(text) from public;
grant execute on function public.normalize_artist_slug(text) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Estado de artista sobre el perfil editorial existente.
--    artist_profiles ya existe (20261106); aquí solo se amplía.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.artist_profiles
  add column if not exists slug text,
  add column if not exists is_active boolean not null default false,
  add column if not exists approved_at timestamptz,
  add column if not exists approved_by uuid references auth.users(id) on delete set null;

do $$ begin
  if not exists (select 1 from pg_constraint
    where conrelid = 'public.artist_profiles'::regclass and conname = 'artist_profiles_slug_check') then
    alter table public.artist_profiles
      add constraint artist_profiles_slug_check
      check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
  end if;
end $$;

create unique index if not exists artist_profiles_slug_ci
  on public.artist_profiles (lower(slug)) where slug is not null;
create index if not exists artist_profiles_active_idx
  on public.artist_profiles (is_active, slug);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Dinero del artista: Stripe Connect propio y renta de la plataforma.
--    Separado del perfil editorial para que lo económico no dependa de lo
--    visual. La renta es un mes adelantado, sin permanencia: se paga cuando se
--    quiere estar visible y, al vencer, el artista deja de ser visible sin
--    perder su trabajo. Exentar de renta lo decide exclusivamente el Admin.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.artist_commerce (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  stripe_account_id text unique,
  stripe_account_status text not null default 'none'
    check (stripe_account_status in ('none', 'created', 'onboarding', 'restricted', 'ready')),
  charges_enabled boolean not null default false,
  payouts_enabled boolean not null default false,
  details_submitted boolean not null default false,
  onboarding_completed_at timestamptz,
  rent_exempt boolean not null default false,
  rent_paid_until timestamptz,
  rent_amount_minor integer not null default 50000
    check (rent_amount_minor >= 0),
  rent_currency text not null default 'MXN'
    check (rent_currency ~ '^[A-Z]{3}$'),
  rent_interval text not null default 'month'
    check (rent_interval in ('month', 'year')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.artist_commerce TO authenticated;
GRANT ALL ON public.artist_commerce TO service_role;

alter table public.artist_commerce enable row level security;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Comprobaciones de artista sin recursión de RLS. Se definen después de las
--    columnas y tablas que consultan y antes que las políticas que las usan.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.is_active_artist(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.artist_profiles
    where profile_id = _user_id
      and is_active = true
  )
$$;

-- Un artista aprobado puede gestionar su cuenta aunque el mes ya haya vencido;
-- lo que se pierde al vencer es la visibilidad pública, no el acceso a su panel.
create or replace function public.can_manage_artist(_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_jbu_admin()
      or (_profile_id is not null
          and _profile_id = (select auth.uid())
          and public.is_active_artist((select auth.uid())))
$$;

-- Visibilidad pública: aprobado Y con el mes pagado en vigor (o exento).
-- Al vencer el mes el artista deja de aparecer en público hasta volver a
-- pagar; su trabajo no se borra.
create or replace function public.artist_is_visible(_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.artist_profiles p
    join public.artist_commerce c on c.profile_id = p.profile_id
    where p.profile_id = _profile_id
      and p.is_active = true
      and (c.rent_exempt = true or c.rent_paid_until > now())
  )
$$;

revoke all on function public.is_active_artist(uuid) from public, anon;
grant execute on function public.is_active_artist(uuid) to authenticated, service_role;
revoke all on function public.can_manage_artist(uuid) from public, anon;
grant execute on function public.can_manage_artist(uuid) to authenticated, service_role;
-- La visibilidad la decide una política que también rige para anon, así que
-- anon necesita ejecutarla. La función es SECURITY DEFINER con search_path
-- fijo y solo devuelve si un perfil ya es público: no revela datos privados.
revoke all on function public.artist_is_visible(uuid) from public;
grant execute on function public.artist_is_visible(uuid) to anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Solicitud de alta: un artista pide entrar y el Admin aprueba o rechaza.
--    Una fila por usuario; tras un rechazo la misma fila vuelve a 'pending'.
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.artist_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 120),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 60),
  statement_es text check (statement_es is null or char_length(statement_es) <= 4000),
  statement_en text check (statement_en is null or char_length(statement_en) <= 4000),
  portfolio_url text check (portfolio_url is null or portfolio_url ~ '^https?://'),
  contact_email text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  review_note text check (review_note is null or char_length(review_note) <= 2000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id),
  unique (slug)
);

create index if not exists artist_applications_status_idx
  on public.artist_applications (status, created_at desc);

-- Data API: quien solicita escribe lo suyo; el Admin revisa; service_role total.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.artist_applications TO authenticated;
GRANT ALL ON public.artist_applications TO service_role;

alter table public.artist_applications enable row level security;

drop policy if exists "artist applications own read" on public.artist_applications;
create policy "artist applications own read" on public.artist_applications
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_jbu_admin());

drop policy if exists "artist applications own insert" on public.artist_applications;
create policy "artist applications own insert" on public.artist_applications
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and not public.is_active_artist((select auth.uid()))
  );

-- El artista reabre su propia solicitud rechazada; no puede aprobarse a sí mismo.
drop policy if exists "artist applications own resubmit" on public.artist_applications;
create policy "artist applications own resubmit" on public.artist_applications
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and status = 'rejected'
    and not public.is_active_artist((select auth.uid()))
  )
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
  );

drop policy if exists "artist applications admin all" on public.artist_applications;
create policy "artist applications admin all" on public.artist_applications
  for all to authenticated
  using (public.is_jbu_admin())
  with check (public.is_jbu_admin());

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Políticas del perfil editorial: lectura pública solo con el mes en vigor
--    y el artista puede editar su propio contenido.
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "artist profiles public read" on public.artist_profiles;
create policy "artist profiles public read" on public.artist_profiles
  for select to anon, authenticated
  using (about_enabled and public.artist_is_visible(profile_id));

-- El perfil lo crea el Admin al aprobar la solicitud (así nadie se autoactiva);
-- el artista solo edita su propio contenido ya aprobado.
drop policy if exists "artist profiles owner insert" on public.artist_profiles;
create policy "artist profiles owner insert" on public.artist_profiles
  for insert to authenticated
  with check (
    profile_id = (select auth.uid())
    and is_active = false
    and exists (
      select 1 from public.artist_applications
      where user_id = (select auth.uid()) and status = 'approved'
    )
  );

drop policy if exists "artist profiles owner update" on public.artist_profiles;
create policy "artist profiles owner update" on public.artist_profiles
  for update to authenticated
  using (
    profile_id = (select auth.uid())
    and public.is_active_artist((select auth.uid()))
  )
  with check (
    profile_id = (select auth.uid())
    and public.is_active_artist((select auth.uid()))
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Políticas del comercio del artista: cada quien ve lo suyo; el Admin manda.
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "artist commerce own read" on public.artist_commerce;
create policy "artist commerce own read" on public.artist_commerce
  for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_jbu_admin());

drop policy if exists "artist commerce admin all" on public.artist_commerce;
create policy "artist commerce admin all" on public.artist_commerce
  for all to authenticated
  using (public.is_jbu_admin())
  with check (public.is_jbu_admin());

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. Autoría de productos, subastas y eventos de subasta.
--    Las obras ya usan artworks.artist_profile_id; las demás tablas no tenían
--    dueño, así que se añade la misma referencia.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.products
  add column if not exists artist_profile_id uuid references public.profiles(id) on delete set null;
alter table public.auctions
  add column if not exists artist_profile_id uuid references public.profiles(id) on delete set null;
alter table public.auction_events
  add column if not exists artist_profile_id uuid references public.profiles(id) on delete set null;

create index if not exists products_artist_profile_idx
  on public.products (artist_profile_id) where artist_profile_id is not null;
create index if not exists auctions_artist_profile_idx
  on public.auctions (artist_profile_id) where artist_profile_id is not null;
create index if not exists auction_events_artist_profile_idx
  on public.auction_events (artist_profile_id) where artist_profile_id is not null;

-- ─────────────────────────────────────────────────────────────────────────────
-- 10. Autoría heredada: un lote toma el autor de la obra origen. El Admin puede
--     corregirlo después; el trigger solo rellena cuando viene vacío.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.assign_artist_ownership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _artist uuid;
begin
  if new.artist_profile_id is not null then
    return new;
  end if;

  if tg_table_name = 'auctions' then
    select a.artist_profile_id into _artist
      from public.artworks a
      where a.id = new.artwork_id
      limit 1;
  end if;

  if _artist is not null then
    new.artist_profile_id := _artist;
  end if;
  return new;
end $$;

drop trigger if exists auctions_assign_artist on public.auctions;
create trigger auctions_assign_artist
  before insert on public.auctions
  for each row execute function public.assign_artist_ownership();

-- ─────────────────────────────────────────────────────────────────────────────
-- 10b. Campo protegido: un artista puede editar su catálogo, pero nunca el
--      resultado de una venta. Sin esto, la política amplia de artista bastaría
--      para declararse dueño de una obra, marcarla VENDIDA o adjudicarse un
--      lote. No aplica a service_role ni a tareas internas (auth.uid() nulo),
--      que siguen escribiendo esos campos por los caminos ya existentes.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.guard_artist_artwork_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if public.is_jbu_admin() then
    return new;
  end if;

  if new.current_owner_id    is distinct from old.current_owner_id
     or new.pending_owner_id    is distinct from old.pending_owner_id
     or new.reserved_order_id   is distinct from old.reserved_order_id
     or new.ownership_status    is distinct from old.ownership_status
     or new.availability_status is distinct from old.availability_status
     or new.status              is distinct from old.status
     or new.pending_claim_source    is distinct from old.pending_claim_source
     or new.pending_claim_group_id  is distinct from old.pending_claim_group_id
     or new.is_historical_version   is distinct from old.is_historical_version
     or new.historical_version_number is distinct from old.historical_version_number
     or new.version_display_order   is distinct from old.version_display_order
     or new.artist_profile_id   is distinct from old.artist_profile_id then
    raise exception 'artist_field_guard';
  end if;

  return new;
end $$;

drop trigger if exists artworks_artist_field_guard on public.artworks;
create trigger artworks_artist_field_guard
  before update on public.artworks
  for each row execute function public.guard_artist_artwork_fields();

create or replace function public.guard_artist_auction_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  if public.is_jbu_admin() then
    return new;
  end if;

  if new.winner_id       is distinct from old.winner_id
     or new.winning_amount is distinct from old.winning_amount
     or new.sale_type     is distinct from old.sale_type
     or new.payment_status is distinct from old.payment_status
     or new.paid_at       is distinct from old.paid_at
     or new.payment_due_at is distinct from old.payment_due_at
     or new.stripe_session_id is distinct from old.stripe_session_id
     or new.current_bid   is distinct from old.current_bid
     or new.current_bidder_id is distinct from old.current_bidder_id
     or new.bid_count     is distinct from old.bid_count then
    raise exception 'artist_field_guard';
  end if;

  return new;
end $$;

drop trigger if exists auctions_artist_field_guard on public.auctions;
create trigger auctions_artist_field_guard
  before update on public.auctions
  for each row execute function public.guard_artist_auction_fields();

revoke all on function public.guard_artist_artwork_fields() from public;
revoke all on function public.guard_artist_auction_fields() from public;

-- ─────────────────────────────────────────────────────────────────────────────
-- 11. Políticas aditivas de artista sobre las tablas que ya existen.
--     No se toca ninguna política previa: solo se suman reglas de artista.
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "artists manage own artworks" on public.artworks;
create policy "artists manage own artworks" on public.artworks
  for all to authenticated
  using (public.can_manage_artist(artist_profile_id))
  with check (
    public.can_manage_artist(artist_profile_id)
    and public.is_active_artist((select auth.uid()))
  );

drop policy if exists "artists manage own products" on public.products;
create policy "artists manage own products" on public.products
  for all to authenticated
  using (public.can_manage_artist(artist_profile_id))
  with check (
    public.can_manage_artist(artist_profile_id)
    and public.is_active_artist((select auth.uid()))
  );

drop policy if exists "artists manage own auctions" on public.auctions;
create policy "artists manage own auctions" on public.auctions
  for all to authenticated
  using (public.can_manage_artist(artist_profile_id))
  with check (
    public.can_manage_artist(artist_profile_id)
    and public.is_active_artist((select auth.uid()))
  );

drop policy if exists "artists manage own auction events" on public.auction_events;
create policy "artists manage own auction events" on public.auction_events
  for all to authenticated
  using (public.can_manage_artist(artist_profile_id))
  with check (
    public.can_manage_artist(artist_profile_id)
    and public.is_active_artist((select auth.uid()))
  );

commit;

-- ─────────────────────────────────────────────────────────────────────────────
-- 12. Alta inicial del artista actual del sitio: slug propio, activo y con el
--     rol de artista. Idempotente; no toca otras filas.
-- ─────────────────────────────────────────────────────────────────────────────
update public.artist_profiles
   set slug = coalesce(slug, 'josue-beltran-uresti'),
       is_active = true,
       approved_at = coalesce(approved_at, now()),
       approved_by = coalesce(approved_by, 'd6700fed-08c6-4434-9ebd-1c5bfb10bf24'::uuid)
 where profile_id = 'd6700fed-08c6-4434-9ebd-1c5bfb10bf24';

insert into public.user_roles (user_id, role)
values ('d6700fed-08c6-4434-9ebd-1c5bfb10bf24', 'artist')
on conflict (user_id, role) do nothing;

insert into public.artist_commerce (profile_id, rent_paid_until)
values ('d6700fed-08c6-4434-9ebd-1c5bfb10bf24', now() + interval '100 years')
on conflict (profile_id) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 13. Auditoría de solo lectura. Ejecutar ANTES de aplicar y volver a
--     ejecutar después para confirmar que nada existente se perdió.
-- ─────────────────────────────────────────────────────────────────────────────
-- select table_name, column_name, data_type
--   from information_schema.columns
--  where table_schema = 'public'
--    and table_name in ('artworks','products','auctions','auction_events',
--                       'artist_profiles','artist_applications','artist_commerce','user_roles')
--  order by table_name, ordinal_position;
--
-- select cls.relname, pol.polname, r.rolname as applies_to, pol.polcmd,
--        pol.polqual, pol.polwithcheck
--   from pg_policy pol
--   join pg_class cls on cls.oid = pol.polrelid
--   left join pg_roles r on r.oid = pol.polroleid
--  where cls.relname in ('artworks','products','auctions','auction_events')
--  order by cls.relname, pol.polname;
--
-- select count(*) filter (where artist_profile_id is not null) as linked,
--        count(*) filter (where artist_profile_id is null)     as unlinked
--   from public.artworks;
