-- Esquema mínimo que replica los requisitos previos de la migración
-- 20270110_multi_artist_identity.sql sobre un Postgres limpio.
-- Imita lo que ya existe en producción según las migraciones versionadas.

-- Los roles son globales del clúster: se crean solo si faltan.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

create schema if not exists auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  created_at timestamptz not null default now()
);

-- auth.uid() configurable por prueba (en producción lo deriva PostgREST del JWT).
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb
$$;

create schema if not exists public;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;

-- ── Roles separados (20261031_user_roles.sql), SIN el valor 'artist' ──
create type public.app_role as enum ('admin', 'moderator', 'user');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "Users can read their own roles" on public.user_roles
  for select to authenticated using (auth.uid() = user_id);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke all on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create or replace function public.is_jbu_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role::text = 'admin')
$$;
revoke all on function public.is_jbu_admin() from public, anon;
grant execute on function public.is_jbu_admin() to authenticated, service_role;

-- ── profiles (existe en producción, no versionado) ──
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  xp integer not null default 0,
  created_at timestamptz not null default now()
);
grant select on public.profiles to authenticated;
grant all on public.profiles to service_role;

-- ── site_settings (20261106 añade primary_artist_profile_id) ──
create table public.site_settings (
  id boolean primary key default true,
  social_sharing jsonb,
  primary_artist_profile_id uuid references public.profiles(id)
);
grant select on public.site_settings to anon, authenticated;
grant all on public.site_settings to service_role;

-- ── artist_profiles (20261106_artist_profiles.sql) ──
create table public.artist_profiles (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  display_name text not null,
  location_es text,
  location_en text,
  about_title_es text,
  about_title_en text,
  biography_es text,
  biography_en text,
  profile_image_url text,
  contact_email text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  website_url text check (website_url is null or website_url ~ '^https?://'),
  instagram_url text check (instagram_url is null or instagram_url ~ '^https?://'),
  about_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) default auth.uid()
);
grant select on public.artist_profiles to anon, authenticated;
grant insert, update, delete on public.artist_profiles to authenticated;
grant all on public.artist_profiles to service_role;
alter table public.artist_profiles enable row level security;
create policy "artist profiles public read" on public.artist_profiles
  for select to anon, authenticated using (about_enabled);
create policy "artist profiles admin all" on public.artist_profiles
  for all to authenticated using (public.is_jbu_admin()) with check (public.is_jbu_admin());

-- ── artworks (columnas relevantes; RLS de producción solo Admin) ──
create table public.artworks (
  id uuid primary key default gen_random_uuid(),
  sku text unique,
  title text,
  title_en text,
  medium text,
  medium_en text,
  year integer,
  dimensions text,
  base_price_mxn numeric(12,2),
  status text not null default 'AVAILABLE',
  physical_edition_type text,
  price_display_mode text not null default 'SHOW_PRICE',
  artist_profile_id uuid references public.profiles(id) on delete set null,
  ownership_status text,
  availability_status text,
  current_owner_id uuid,
  pending_owner_id uuid,
  reserved_order_id uuid,
  pending_claim_source text,
  pending_claim_group_id uuid,
  is_historical_version boolean not null default false,
  historical_version_number integer,
  version_display_order integer,
  created_at timestamptz not null default now()
);
create index artworks_artist_profile_id_idx on public.artworks(artist_profile_id);
grant select on public.artworks to anon, authenticated;
grant insert, update, delete on public.artworks to authenticated;
grant all on public.artworks to service_role;
alter table public.artworks enable row level security;
create policy "artworks admin write" on public.artworks
  for all to authenticated using (public.is_jbu_admin()) with check (public.is_jbu_admin());

-- ── products (20261208_independent_product_catalog.sql) ──
create table public.product_families (
  code text primary key
);
create table public.artwork_prints (
  id uuid primary key default gen_random_uuid()
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  sku text not null check (length(trim(sku)) between 1 and 100),
  family_code text not null references public.product_families,
  title_es text not null check (length(trim(title_es)) between 1 and 240),
  title_en text, description_es text, description_en text,
  status text not null default 'draft' check (status in ('draft','configuring','pending_review','ready','published','archived')),
  legacy_artwork_id uuid references public.artworks(id) on delete set null,
  legacy_source text check (legacy_source in ('artwork','prints')),
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (legacy_artwork_id, legacy_source)
);
create unique index products_sku_ci on public.products (lower(trim(sku)));
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant all on public.products to service_role;
alter table public.products enable row level security;
create policy "products admin write" on public.products
  for all to authenticated using (public.is_jbu_admin()) with check (public.is_jbu_admin());

-- ── auctions / auction_events (20261014 y 20261015) ──
create table public.auction_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  subtitle text,
  description text,
  cover_image_url text,
  starts_at timestamptz not null,
  closing_starts_at timestamptz,
  status text not null default 'DRAFT' check (status in ('DRAFT','UPCOMING','LIVE','CLOSING','ENDED','CANCELLED')),
  featured boolean not null default false,
  sequential_closing_enabled boolean not null default false,
  closing_interval_minutes integer not null default 2 check (closing_interval_minutes between 1 and 240),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closing_starts_at is null or closing_starts_at > starts_at)
);
grant select on public.auction_events to anon, authenticated;
grant insert, update, delete on public.auction_events to authenticated;
grant all on public.auction_events to service_role;
alter table public.auction_events enable row level security;
create policy "auction events admin all" on public.auction_events
  for all to authenticated using (public.is_jbu_admin()) with check (public.is_jbu_admin());

create table public.auctions (
  id uuid primary key default gen_random_uuid(),
  artwork_id uuid not null references public.artworks(id) on delete restrict,
  status text not null default 'DRAFT'
    check (status in ('DRAFT','UPCOMING','LIVE','ENDED','SOLD','RESERVE_NOT_MET','CANCELLED')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  starting_bid numeric(12,2) not null check (starting_bid > 0),
  reserve_price numeric(12,2) check (reserve_price is null or reserve_price > 0),
  buy_now_price numeric(12,2) check (buy_now_price is null or buy_now_price > 0),
  minimum_increment numeric(12,2) not null default 500 check (minimum_increment > 0),
  current_bid numeric(12,2),
  current_bidder_id uuid references auth.users(id),
  bid_count integer not null default 0,
  winner_id uuid references auth.users(id),
  winning_amount numeric(12,2),
  sale_type text,
  payment_status text not null default 'NONE',
  paid_at timestamptz,
  payment_due_at timestamptz,
  stripe_session_id text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  auction_event_id uuid references public.auction_events(id) on delete set null,
  lot_number integer check (lot_number is null or lot_number > 0),
  lot_order integer
);
grant select on public.auctions to anon, authenticated;
grant insert, update, delete on public.auctions to authenticated;
grant all on public.auctions to service_role;
alter table public.auctions enable row level security;
create policy "auctions admin all" on public.auctions
  for all to authenticated using (public.is_jbu_admin()) with check (public.is_jbu_admin());

-- ── Datos de ejemplo ──
insert into auth.users (id, email) values
  ('d6700fed-08c6-4434-9ebd-1c5bfb10bf24', 'admin@jbu.test'),
  ('11111111-1111-1111-1111-111111111111', 'artista@jbu.test'),
  ('22222222-2222-2222-2222-222222222222', 'visitante@jbu.test');

insert into public.profiles (id, full_name, email) values
  ('d6700fed-08c6-4434-9ebd-1c5bfb10bf24', 'Josué Beltrán Uresti', 'admin@jbu.test'),
  ('11111111-1111-1111-1111-111111111111', 'Ana Ríos', 'artista@jbu.test'),
  ('22222222-2222-2222-2222-222222222222', 'Coleccionista', 'visitante@jbu.test');

insert into public.user_roles (user_id, role) values
  ('d6700fed-08c6-4434-9ebd-1c5bfb10bf24', 'admin');

insert into public.site_settings (id, primary_artist_profile_id)
values (true, 'd6700fed-08c6-4434-9ebd-1c5bfb10bf24');

insert into public.artist_profiles (profile_id, display_name, about_enabled) values
  ('d6700fed-08c6-4434-9ebd-1c5bfb10bf24', 'Josué Beltrán Uresti', true);

insert into public.product_families (code) values ('print');

insert into public.artworks (id, sku, title, medium, artist_profile_id) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'JBU-001', 'Quantum Drift', 'Mixed media', 'd6700fed-08c6-4434-9ebd-1c5bfb10bf24'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'JBU-002', 'Sin autor', 'Óleo', null);
