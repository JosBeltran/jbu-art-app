# JBU Wall Art Evolution · seguimiento maestro

Corte del 13 de diciembre de 2026 UTC. [Fase 1](wall-art-identity.md) y [PR 166](https://github.com/JosBeltran/jbu-art-app/pull/166). Al iniciar 1B, main ya incorporaba el merge 04f484b. El árbol coincide con b82d091. Este seguimiento consolida el documento de identidad y los requisitos de la iniciativa. No se localizó otro maestro independiente.

## Decisión

Mantener detenida la escritura masiva. La versión pública de Railway devolvió «We could not load the prints right now» dos veces en la ficha de V09 para México. En el código integrado se reprodujo TypeError al invocar map sobre una selección individual. El esquema usa product_variant_id como PK y FK, de modo que el cliente debe admitir una relación 1:1. La corrección acepta objeto, arreglo o ausencia y exige proveedor y UID coincidentes. La metadata de la página usa la familia localizada. Sin logs del servidor no se atribuye el incidente en vivo exclusivamente a esta causa.

## Fase 3 · investigación y laboratorio

[Resultados, fuentes y prompt de continuidad](wall-art-mockups.md). Base c67afb7 con #166 y #167 integrados. [#168](https://github.com/JosBeltran/jbu-art-app/pull/168) sigue en borrador. Las capturas permiten comparar la presentación, queda pendiente demostrar una exportación exacta autorizada. Sin cambios de producción.

Siguen abiertas 2B (reconciliación autorizada por separado), 3 (mockups oficiales), 4 (renderizado físico), 5 (experiencia pública y curaduría) y 6 (validación integral hasta fabricación).

## Evidencia por familia

| Familia | Estado local | Evidencia y límite |
| --- | --- | --- |
| Poster | PASS | Stock y rechazo de tarjetas, muestra real, borrador aislado |
| Fine Art | PASS | 116 filas de la hoja Fine Art, 106 aceptadas y diez desactivadas antes de tamaño y país |
| Framed Poster | PASS | UID, marco y papel recuperados. Incluye el caso montado |
| Framed Fine Art | PASS | El catálogo, prefijo, papel, perfil y material se comprobaron en las 7,089 filas, 164 padres, sin discrepancia de UID. Incluye pruebas de montaje |
| Canvas | PASS | Construcción, medidas, orientación y snapshot |
| Framed Canvas | PASS | 130 grupos de caché ponderados por frecuencia, 702 configuraciones, 231 compatibles con presets, 438 sin coincidencia y 33 contradicciones. Doce coincidencias con formatos verticales de V09 |
| Acrylic | PASS local / FAIL público | V09 figura en las 59 variantes listadas de la obra. Precio MXN 4,453.92, padre publicado, variante activa, Artwork Print abierto y activo |
| Metal | BLOCKED | Cinco matrices vacías y ningún candidato con UID metallic. Sin credencial Gelato disponible. La simulación no acredita medidas, grosor, acabado, grano, mercados ni persistencia de un UID auténtico |

Mercados MX y US simulados, configuraciones y snapshots revisados con muestras del proveedor salvo Metal. La persistencia de ocho familias usa controles A2 aislados. Las coincidencias dimensionales no certifican precio, venta, wrapping o archivo. No se emitieron órdenes. Las 197 pruebas incluyen filtros y carrito. Se ejecutaron con `node --test lib/productCatalog/*.test.js lib/printDetailCache.test.js tests/catalogPrintDiscovery.test.mjs lib/guestPrintCart.test.js`. ESLint pasó en los JS y JSX modificados.

### V09

Se usó el UID acrylic_print_product_af_500x700-mm_ap_4-mm_ae_none_cl_4-0_ver. Se comprobó en lectura la elegibilidad de listado y compra. Con los identificadores de obra, variante, SKU, libro y entrada de precio observados, se ejecutaron hydrateFineArtVariants, catalogCartProjection y startFineArtCheckout con PostgREST, envío y Stripe simulados. La línea retuvo familia, SKU, UID y 445392 unidades menores. Checkout en vivo y validación de todas las compras anteriores NOT TESTED. La consulta global de elegibilidad agotó el tiempo. En staging verificar detalle, filtros ES/EN, SKU, enlace de variante y checkout sin pago, comparando el conjunto comprable antes y después.

### V12

La sesión indicada sigue abierta con 29 candidatos y 94 selecciones, sin variantes guardadas. No existe en esta obra una sesión persistida de exactamente 44. Hay 50 coincidencias actuales por proveedor, variante y Artwork Print no archivado. El complemento de 44 incluye 36 formatos inactivos y ocho activos. Se reconstruyó localmente el complemento con las referencias de proveedor, tamaños, bordes y activación observados y datos auxiliares simulados. El lote rechazó el formato inactivo con studio_artwork_print_required y dejó cero padres. El subconjunto de ocho pasó y fue idempotente. La composición de este complemento incluye aluminio y madera. No se puede identificar con el intento histórico solo de madera.

El control independiente de 22 UID de madera por dos porcentajes guardó 44 SKU distintos bajo un padre, 22 al 5 % y 22 al 10 %. Repetir la sesión conserva IDs. Otra sesión idéntica produce studio_variant_exists y revierte el lote. La prueba usa los índices por candidato, configuración y Artwork Print de 20261230. No hubo colisión de SKU ni UNIQUE. Una sesión posterior guardó 70 variantes con 70 SKU bajo un padre, 56 activas y 14 borradores, 35 por porcentaje. No confundir esos registros posteriores con una escritura parcial anterior. La causa histórica exacta queda BLOCKED sin Response o logs fechados.

## Migración y recuperación

PASS en PGlite aislado. Se compararon IDs públicos antes y después sobre datos de prueba no vacíos. Verificación de producción exclusivamente SELECT. Los cuerpos de save_wall_art_studio_core, fine_art_studio_default_mockups, guard_studio_variant y studio_print_master_resolution coinciden tras normalizar saltos de línea. Ya existen metal y el trigger habilitado. No volver a ejecutar 20270126. CREATE FUNCTION y CREATE TRIGGER no son repetibles. Las altas de diccionario toleran conflictos. No se cambian precios, defaults de estado o activación, SKU ni identificadores. El trigger omite selecciones sin Artwork Print y serializa por su ID. No resuelve duplicados históricos ni une padres.

Para una base nueva respetar la secuencia hasta 20270125, en particular catálogo e identidad de selección de diciembre, mockup por defecto de 20270101, bordes de 20270120 y resolución de maestro de 20270123. La prueba usa un esquema de fixtures con esas dependencias relevantes, sin clonar producción. Guardar definiciones, permisos y respaldo antes de una instalación. Ante fallo dentro de la transacción revertirla. Después de commit, preferir una migración correctiva revisada y ensayada en copia aislada restaurando las funciones previas y sus permisos, conservando la familia referenciada. No quitar la protección de duplicados mientras haya escrituras ni borrar productos. Rollback operativo NOT TESTED.

## Dry run de la fase 2

[Consulta de solo lectura](../scripts/audit-wall-art-identity.sql). El CSV previo y la consulta contienen 9,112 variantes. Ningún padre del CSV mezcla propuestas. Las 9,106 identidades con catálogo tienen evidencia para el nombre comercial, pero ese resultado por sí solo no autoriza escribir.

| Disposición | Filas | Activas |
| --- | ---: | ---: |
| Candidatas a atributo comercial | 5341 | 3837 |
| Identidad compartida, retener | 3539 | 2248 |
| Familia técnica ya suficiente | 147 | 129 |
| Archivadas, conservar | 79 | 0 |
| Manual sin catálogo | 6 | 0 |

Los 1,532 grupos de riesgo cruzan padres, 1,369 de Framed Fine Art y 163 de Poster. En 908 hay varias variantes activas. La clave compara Artwork Print, proveedor, producto, variante y configuración. Revisar por separado destinos, listas de precio, edición, pedidos, estado y configuración de artista. Evitar cualquier deduplicación automática. Recuperar papel, marco, color, perfil y orientación desde snapshot. No agrupar los productos por el nuevo nombre. Mantener los filtros de papel, tamaño, borde, marco, país y disponibilidad y comparar las variantes seleccionadas por URL. Solo invalidar fichas y lotes públicos de IDs efectivamente modificados tras aprobación. No renovar el índice para cambiar etiquetas.

## Índice y entornos

FAIL operativo. Gelato sigue queued en página 536, mounted-framed-posters, offset 4450. Cinco errores, último provider_unreachable. No hay revisión activa ni reserva vigente, ya venció el tiempo de espera. schedule_enabled está apagado. Eso controla nuevas revisiones, no impide avanzar una existente. La ruta GET/POST /api/cron/supplier-catalog llama a scheduledSupplierSync y advanceSupplierSync. claim_supplier_catalog_batch reserva 90 segundos. La ruta procesa también Prodigi. El worker de maestros es independiente.

BLOCKED para verificar variables privadas y logs. No hay vercel.json ni programación Railway en el repositorio que demuestre ejecución periódica. Verificar el proyecto Supabase del servidor y del cliente en Railway y Vercel sin exponer secretos, credencial de servicio, GELATO_API_KEY, CRON_SECRET, destino y logs HTTP del programador. No usar Railway como staging hasta demostrar aislamiento. Sin evidencia de invocaciones no se puede distinguir falta de programación, rechazo de autorización o fallo de conectividad. Tras autorización avanzar un lote Gelato de la revisión existente desde Studio, verificar checkpoint e incremento de páginas, luego habilitar una sola programación supervisada. No reiniciar, limpiar ni promover una revisión incompleta. Revalidar la clasificación de páginas antiguas antes de promover.

## Roadmap abierto

- Fase 2. Reconciliar identidades, revisar los grupos y seis excepciones, ampliar cobertura por mercado y validar Metal real.
- Fase 3. Integrar mockups oficiales con licencia, referencias por UID y prioridad de mockups dinámicos por padre, obra o versión y catálogo.
- Fase 4. Acrylic con grosor y montaje, Canvas con bastidor, profundidad, caras laterales y wrapping, Framed Canvas con medidas frontales y exteriores, Metal con acabado, grano y montaje. Mantener marco, perfil, color y bordes artísticos independientes de fabricación.
- Fase 5. Catálogo, filtros, detalle y curaduría en ambientes calibrados, país, moneda y carrito.
- Fase 6. Validación integral de publicación, compra, checkout, preparación y fabricación simulada. Sin órdenes reales.

## Prompt de continuidad

Continúa JBU Wall Art Evolution Fase 2. Lee docs/wall-art-evolution.md y docs/wall-art-identity.md y verifica qué correcciones de 1B están integradas. Demuestra aislamiento de staging antes de escribir. Valida V09 Acrylic de ficha a checkout simulado y conserva los dos bordes de V12. Ejecuta scripts/audit-wall-art-identity.sql en solo lectura y compara el resultado con las 9,112 variantes. Revisa primero los 1,532 grupos con identidad compartida y mantén las seis excepciones manuales. Contrasta precios, mercados, referencias de pedidos, marcos, perfiles y filtros. Obtén UID auténticos de metallic mediante Gelato y revisa el checkpoint del índice sin reiniciarlo. Prepara un plan reversible por ID y un dry run de actualización e invalidación selectiva. Presenta diferencias y pruebas antes de solicitar autorización. No apliques reclasificaciones, no borres, no despliegues, no hagas merge ni generes órdenes. Mantén abiertas las fases 3 a 6.
