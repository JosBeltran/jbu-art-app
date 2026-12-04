# Validación de la fase multi-artista

Estos dos archivos no se ejecutan en producción. Sirven para comprobar la
migración `20270110_multi_artist_identity.sql` sobre un Postgres limpio.

1. `00-mock-schema.sql` replica lo que la migración necesita encontrar ya
   creado: roles de datos, `auth.uid()`, `user_roles` con `has_role`,
   `is_jbu_admin()`, `profiles`, `site_settings`, `artist_profiles`, `artworks`,
   `products`, `auctions` y `auction_events`, con sus políticas de Admin.
2. La migración se aplica después.
3. `10-rls-behavior.sql` ejecuta 20 comprobaciones de comportamiento cambiando
   de rol y simulando `auth.uid()`: sin aprobar no se publica, nadie se
   autoaprueba ni se autoactiva, no se publica a nombre de otro, no se finge una
   venta ni se toma la propiedad de una obra, no se adjudica uno su propio lote,
   el mes vencido oculta al artista sin borrar su trabajo y el Admin y
   `service_role` conservan sus caminos habituales.

Cada comprobación imprime `PASS` o `FAIL`. Se corrieron con PostgreSQL 17.12.
