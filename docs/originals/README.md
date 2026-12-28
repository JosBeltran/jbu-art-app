# Originales y tipografía institucional

Comparación en Chrome local a 1440 × 960 contra main (cae9883). Las fichas usan la misma URL de imagen y la misma posición del puntero. No se editaron activos.

[Inicio del catálogo antes](before-grid.png) · [Orden curatorial](after-grid.png) · [Footer antes](before-footer.png) · [Footer después](after-footer.png)

| Obra | Antes | Después |
|---|---|---|
| Urbanos No. 07 — Ciudad Resonante | ![](before-totemsurbanos-07.png) | ![](after-totemsurbanos-07.png) |
| Urban Totem N° 02 | ![](before-masterpieces-71.png) | ![](after-masterpieces-71.png) |
| Signal Totem No. 01 | ![](before-masterpieces-60.png) | ![](after-masterpieces-60.png) |
| Urban Relic No. 01 | ![](before-urbanrelics-01.png) | ![](after-urbanrelics-01.png) |

[Prints antes](before-prints.png) · [Prints después](after-prints.png)

## Cambios y operación

CatalogClient activaba galleryPrint en ambas modalidades. El contenedor añadía margen, degradado y borde interior. La clase de imagen aplicaba dos drop-shadow y zoom al pasar el cursor. EditorialCard distingue originalPhoto y conserva el pie con título, estado y técnica. Catalog.module.css neutraliza esos efectos solamente en la foto. Chrome confirmó contain, filter none y transform none con hover. En GlobalFooter.module.css se alinearon los rótulos con IBM Plex Mono 400 y el título con IBM Plex Sans Light 300, verificados en Chrome.

En Admin → Series, el campo de orden de portada también define el catálogo. Menor número primero, cero sin prioridad en catálogo. Las series empatadas se ordenan por nombre y clave, las obras sin serie van al final. Se resuelve series_id antes del nombre histórico. Dentro de cada serie abre la obra principal existente, después created_at descendente e id. Se conserva la disponibilidad de obras vendidas y la visibilidad de versiones de getArtworks.

lib/catalogData.server.js y lib/catalogOrder.js preparan el orden y las permutaciones de índices en servidor antes del corte de 24. /catalog y /series/[slug] entregan una sola proyección ligera de las tarjetas elegibles y vectores de posiciones por orden e idioma. CatalogClient conserva los filtros y sort en URL. No se ordenan originales en el navegador. Se conserva la paginación progresiva existente, no hay LIMIT/OFFSET SQL por tanda. Esto evita peticiones al cambiar orden o ampliar resultados, a cambio de transferir las fichas resumidas de los resultados visibles del mercado. Revisar paginación remota si el inventario se acerca al máximo de filas de PostgREST.

Sin caché nueva. La consulta dinámica usa los mismos datos de Series para visibilidad y prioridad en cada petición. Los cambios aparecen al recargar. No hay escrituras, invalidaciones, trabajo en segundo plano ni consultas por tarjeta. Al cambiar el orden se pueden descargar imágenes de las nuevas tarjetas visibles. El observador comprueba la URL vigente antes de ampliar resultados.

## Mediciones

Next dev Webpack en loopback. GET completo en ms, dos calentamientos seguidos de cinco muestras. Percentil por rango más cercano, p95 equivale al máximo. Se instrumentaron temporalmente solicitudes de Undici a PostgREST entre el inicio y fin de getCatalogData. Se retiró el observador antes del commit.

| Ruta | p50 antes → después | p95 antes → después | HTML bytes antes → después |
|---|---:|---:|---:|
| /catalog | 1228 → 631 | 1344 → 756 | 407178 → 229377 |
| /prints?country=MX | 497 → 463 | 536 → 479 | 120967 → 120967 |

Originales pasó de 8 a 5 operaciones PostgREST. Se conservan site_settings, shipping_policies, artworks, series y physical_edition_counts_batch. Se evitan otra consulta de series, artwork_prints y artwork_images. Son llamadas observadas, no el total interno de sentencias SQL de las políticas y la RPC. Las estadísticas SQL compartidas no aíslan la sesión. No se midió tráfico de producción.

EXPLAIN (ANALYZE, BUFFERS) de las claves de artworks por estado, created_at DESC e id dio 309 filas, quicksort 48 KB, 58 bloques compartidos en caché. Para series, simulando nullif(home_order,0), título e id, 22 filas, quicksort 26 KB, 12 bloques. Son planes de referencia con rol de diagnóstico. El agrupamiento real usa Node. Ningún derrame justifica índices ni migraciones.

Chrome en desarrollo, DOMContentLoaded con precalentamiento y contexto nuevo. Originales 4137 → 1782 ms. Peticiones observadas 38 → 42, de las que 4 → 4 fueron /api. El muestreo de la captura final duró 6 segundos frente a 3,6 en la referencia. La carga diferida de imágenes y el modo de desarrollo introducen variación. No hay peticiones nuevas de datos al ordenar. Tras seleccionar precio ascendente, título y recientes hasta URL y dos frames se midieron 36/49/50 → 156/116/100 ms. La muestra final fue más lenta en estas interacciones. Al ampliar 24 → 48 → 72 → 95 obras se midieron 377/203/105 → 124/162/103 ms. Se verificaron 48 resultados de vendidas con OLDEST, después 24 con SERIES manteniendo status=SOLD al reiniciar la página.

En Prints se mantuvieron los primeros productos y los controles de presentación. Las capturas comparan los formatos visibles, no todas las combinaciones comerciales. La primera pareja de cargas DOMContentLoaded dio 1114 → 2011 ms, con 36 peticiones y 4 /api en ambas. En otra serie de cinco cargas por rama, main registró 9850/1165/2200/1340/1315 y la rama 2334/2027/1891/2043/1257 ms. Las medianas fueron 1340 y 2027 ms. La variación y recompilación local impiden atribuir causalidad. Pendiente prioritario para preview es repetir estas mediciones con build optimizado y tráfico concurrente antes de aprobar rendimiento de navegador. No se modificó el motor de Prints.

## Comprobaciones

- node --test lib/catalogSeries.test.js lib/catalogOrder.test.js tests/catalogPrintDiscovery.test.mjs lib/publicPrintDiscovery.test.js (16)
- bun test lib/homeSeries.test.js lib/catalogDiscipline.test.js (19)
- tsc --noEmit correcto. ESLint sin errores y un aviso previo del efecto en Admin Series.
