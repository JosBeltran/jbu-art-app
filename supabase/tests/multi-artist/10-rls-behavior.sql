-- Comportamiento real de las reglas de artista sobre el esquema ya migrado.
-- Cada prueba imprime PASS o FAIL. auth.uid() se simula con request.jwt.claim.sub.

\set ON_ERROR_STOP off
\pset footer off

-- ── Preparación: segundo artista y solicitud pendiente de Ana ──
insert into auth.users (id, email) values
  ('33333333-3333-3333-3333-333333333333', 'otro@jbu.test');
insert into public.profiles (id, full_name, email) values
  ('33333333-3333-3333-3333-333333333333', 'Otro Artista', 'otro@jbu.test');
insert into public.artist_applications (user_id, display_name, slug) values
  ('11111111-1111-1111-1111-111111111111', 'Ana Ríos', 'ana-rios');

-- T1 · Sin aprobar, el artista no puede publicar una obra
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin
  insert into public.artworks (sku, title, artist_profile_id)
    values ('T-1', 'Intento', '11111111-1111-1111-1111-111111111111');
  raise notice 'FAIL T1 · publico sin aprobar pudo publicar';
exception when insufficient_privilege then
  raise notice 'PASS T1 · publico sin aprobar bloqueado';
end $$;

-- T2 · El artista no puede aprobarse a sí mismo (RLS filtra la fila en silencio)
do $$ declare n int; s text; begin
  update public.artist_applications
     set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now()
   where user_id = (select auth.uid());
  get diagnostics n = row_count;
  select status into s from public.artist_applications
    where user_id = (select auth.uid());
  if n = 0 and s = 'pending' then raise notice 'PASS T2 · autoaprobacion bloqueada';
  else raise notice 'FAIL T2 · autoaprobo (% filas, estado %)', n, s; end if;
end $$;

-- T3 · El artista no puede crearse un perfil ya activo
do $$ begin
  insert into public.artist_profiles (profile_id, display_name, is_active)
    values ((select auth.uid()), 'Ana', true);
  raise notice 'FAIL T3 · el artista se autoactivo';
exception when insufficient_privilege then
  raise notice 'PASS T3 · autoactivacion bloqueada';
end $$;

-- T4 · El Admin aprueba la solicitud
reset role; set role authenticated; set request.jwt.claim.sub = 'd6700fed-08c6-4434-9ebd-1c5bfb10bf24';
do $$ declare n int; begin
  update public.artist_applications
     set status = 'approved', reviewed_by = (select auth.uid()), reviewed_at = now()
   where user_id = '11111111-1111-1111-1111-111111111111';
  get diagnostics n = row_count;
  if n = 1 then raise notice 'PASS T4 · Admin aprobo la solicitud';
  else raise notice 'FAIL T4 · la aprobacion no afecto filas (%)', n; end if;
end $$;

-- El Admin crea el perfil activo, el rol y la fila de comercio con el mes pagado
reset role; set role service_role;
insert into public.user_roles (user_id, role) values ('11111111-1111-1111-1111-111111111111', 'artist')
  on conflict do nothing;
insert into public.artist_profiles (profile_id, display_name, slug, is_active, about_enabled, approved_at, approved_by)
values ('11111111-1111-1111-1111-111111111111', 'Ana Ríos', 'ana-rios', true, true, now(),
        'd6700fed-08c6-4434-9ebd-1c5bfb10bf24')
  on conflict (profile_id) do update set is_active = true, slug = excluded.slug;
insert into public.artist_commerce (profile_id, rent_paid_until)
values ('11111111-1111-1111-1111-111111111111', now() + interval '30 days')
  on conflict (profile_id) do update set rent_paid_until = excluded.rent_paid_until;

-- T5 · Ya aprobado, el artista publica y edita su propia obra
reset role; set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ declare n int; begin
  insert into public.artworks (sku, title, artist_profile_id)
    values ('T-5', 'Obra de Ana', '11111111-1111-1111-1111-111111111111');
  update public.artworks set title = 'Obra de Ana editada' where sku = 'T-5';
  get diagnostics n = row_count;
  if n = 1 then raise notice 'PASS T5 · el artista publica y edita su obra';
  else raise notice 'FAIL T5 · la edicion no afecto filas (%)', n; end if;
exception when insufficient_privilege then
  raise notice 'FAIL T5 · el artista aprobado no pudo publicar';
end $$;

-- T6 · No puede tocar la obra de otro artista
do $$ begin
  insert into public.artworks (sku, title, artist_profile_id)
    values ('T-6', 'Ajena', '33333333-3333-3333-3333-333333333333');
  raise notice 'FAIL T6 · pudo publicar a nombre de otro';
exception when insufficient_privilege then
  raise notice 'PASS T6 · publicacion a nombre de otro bloqueada';
end $$;

do $$ declare n int; begin
  update public.artworks set title = 'manipulada' where sku = 'JBU-001';
  get diagnostics n = row_count;
  if n = 0 then raise notice 'PASS T6b · no pudo editar obra ajena';
  else raise notice 'FAIL T6b · edito obra ajena (%)', n; end if;
end $$;

-- T7 · Un lote hereda el autor de la obra origen
do $$ declare _artist uuid; begin
  insert into public.auctions (artwork_id, starts_at, ends_at, starting_bid)
    select id, now(), now() + interval '1 day', 1000
      from public.artworks where sku = 'T-5';
  select artist_profile_id into _artist from public.auctions
    where artwork_id = (select id from public.artworks where sku = 'T-5');
  if _artist = '11111111-1111-1111-1111-111111111111' then
    raise notice 'PASS T7 · el lote heredo el autor de la obra';
  else raise notice 'FAIL T7 · el lote no heredo el autor (%)', _artist; end if;
end $$;

-- T8 · Con el mes pagado, el público ve al artista
reset role; set role anon;
do $$ declare n int; begin
  select count(*) into n from public.artist_profiles where slug = 'ana-rios';
  if n = 1 then raise notice 'PASS T8 · publico ve al artista con mes vigente';
  else raise notice 'FAIL T8 · publico no ve al artista (%)', n; end if;
end $$;

-- T9 · Al vencer el mes, deja de ser visible sin borrar su trabajo
reset role; set role service_role;
update public.artist_commerce set rent_paid_until = now() - interval '1 day'
 where profile_id = '11111111-1111-1111-1111-111111111111';
reset role; set role anon;
do $$ declare n int; begin
  select count(*) into n from public.artist_profiles where slug = 'ana-rios';
  if n = 0 then raise notice 'PASS T9 · mes vencido deja de ser visible';
  else raise notice 'FAIL T9 · sigue visible con mes vencido (%)', n; end if;
end $$;

-- T10 · Con el mes vencido sigue pudiendo gestionar su cuenta
reset role; set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ declare n int; begin
  update public.artworks set title = 'Sigilo tras vencimiento' where sku = 'T-5';
  get diagnostics n = row_count;
  if n = 1 then raise notice 'PASS T10 · mes vencido no le quita su panel';
  else raise notice 'FAIL T10 · no pudo gestionar su obra (%)', n; end if;
exception when insufficient_privilege then
  raise notice 'FAIL T10 · mes vencido le bloqueo el panel';
end $$;

-- T11 · El artista no ve el comercio de otro
do $$ declare n int; begin
  select count(*) into n from public.artist_commerce
    where profile_id = '33333333-3333-3333-3333-333333333333';
  if n = 0 then raise notice 'PASS T11 · no ve el comercio de otro';
  else raise notice 'FAIL T11 · vio el comercio de otro (%)', n; end if;
end $$;

-- T12 · Normalización de slug
reset role;
do $$ declare s text; begin
  select public.normalize_artist_slug('  Ána  Ríos—Z  ') into s;
  if s = 'ana-rios-z' then raise notice 'PASS T12 · slug normalizado: %', s;
  else raise notice 'FAIL T12 · slug inesperado: %', s; end if;
end $$;

-- T13 · El rol de artista existe y la tabla de roles sigue separada
do $$ declare n int; begin
  select count(*) into n from public.user_roles where role::text = 'artist';
  if n >= 1 then raise notice 'PASS T13 · rol artist en tabla separada (%)', n;
  else raise notice 'FAIL T13 · sin rol artist'; end if;
end $$;

-- T14 · Un artista no puede declarar vendida su propia obra
do $$ declare m text; begin
  update public.artworks set status = 'SOLD' where sku = 'T-5';
  raise notice 'FAIL T14 · pudo marcar VENDIDA su obra';
exception when others then
  get stacked diagnostics m = message_text;
  if m = 'artist_field_guard' then raise notice 'PASS T14 · venta fingida bloqueada';
  else raise notice 'FAIL T14 · error inesperado: %', m; end if;
end $$;

-- T15 · No puede ponerse como dueño de su obra
do $$ declare m text; begin
  update public.artworks set current_owner_id = (select auth.uid()) where sku = 'T-5';
  raise notice 'FAIL T15 · pudo asignarse la propiedad';
exception when others then
  get stacked diagnostics m = message_text;
  if m = 'artist_field_guard' then raise notice 'PASS T15 · autoasignacion de propiedad bloqueada';
  else raise notice 'FAIL T15 · error inesperado: %', m; end if;
end $$;

-- T16 · Sí puede seguir editando lo suyo: título y precio
do $$ declare n int; begin
  update public.artworks set title = 'Titulo nuevo', base_price_mxn = 48000
    where sku = 'T-5';
  get diagnostics n = row_count;
  if n = 1 then raise notice 'PASS T16 · edita titulo y precio propios';
  else raise notice 'FAIL T16 · no pudo editar (% filas)', n; end if;
exception when others then
  raise notice 'FAIL T16 · edicion legitima bloqueada';
end $$;

-- T17 · El Admin sí puede cambiar esos campos
reset role; set role authenticated; set request.jwt.claim.sub = 'd6700fed-08c6-4434-9ebd-1c5bfb10bf24';
do $$ declare n int; begin
  update public.artworks set status = 'SOLD' where sku = 'T-5';
  get diagnostics n = row_count;
  if n = 1 then raise notice 'PASS T17 · el Admin sigue pudiendo vender';
  else raise notice 'FAIL T17 · el Admin no pudo vender (%)', n; end if;
exception when others then
  raise notice 'FAIL T17 · el Admin fue bloqueado';
end $$;

-- T18 · service_role (sin usuario de navegador) sigue escribiendo esos campos
reset role; set role service_role;
do $$ declare n int; begin
  update public.artworks set current_owner_id = '22222222-2222-2222-2222-222222222222'
    where sku = 'T-5';
  get diagnostics n = row_count;
  if n = 1 then raise notice 'PASS T18 · service_role no se ve afectado';
  else raise notice 'FAIL T18 · service_role no pudo escribir (%)', n; end if;
exception when others then
  raise notice 'FAIL T18 · service_role fue bloqueado';
end $$;

-- T19 · El artista no puede adjudicarse su propio lote
reset role; set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ declare m text; begin
  update public.auctions set winner_id = (select auth.uid()), payment_status = 'PAID'
    where artwork_id = (select id from public.artworks where sku = 'T-5');
  raise notice 'FAIL T19 · pudo adjudicarse el lote';
exception when others then
  get stacked diagnostics m = message_text;
  if m = 'artist_field_guard' then raise notice 'PASS T19 · adjudicacion propia bloqueada';
  else raise notice 'FAIL T19 · error inesperado: %', m; end if;
end $$;

reset role;
