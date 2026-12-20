# JBU Wall Art Evolution · seguimiento maestro

Estado visual en [Fase 4](#fase-4). Diagnóstico del catálogo en [Fase 2](#fase-2). Los resultados y bloqueos anteriores corresponden a 1B.

Corte del 13 de diciembre de 2026 UTC. [Fase 1](wall-art-identity.md) y [PR 166](https://github.com/JosBeltran/jbu-art-app/pull/166). Al iniciar 1B, main ya incorporaba el merge 04f484b. El árbol coincide con b82d091. Este seguimiento consolida el documento de identidad y los requisitos de la iniciativa. No se localizó otro maestro independiente.

## Decisión histórica de Fase 1B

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

## Fase 2

Base c67afb7, merge de [#167](https://github.com/JosBeltran/jbu-art-app/pull/167) después de [#166](https://github.com/JosBeltran/jbu-art-app/pull/166). Se verificaron el estado exitoso del [despliegue Railway](https://railway.com/project/e22f6c00-f6c0-43c0-8862-a6e41b8a4c5a/service/ae133794-c769-4e46-8d53-fad4cc25f477?id=fe693ee4-c881-4c5c-a3e2-29abdd4ef675&environmentId=151204eb-bf1f-4b24-ac74-66b6720f9ca1) asociado al commit y el comportamiento de la ficha pública. La aplicación no expone el SHA en runtime. Vercel informó failure y enlazó su guía de bloqueo de despliegue de cuenta. Revisar el panel del equipo para conocer el motivo exacto. No atribuir el bloqueo a compilación ni al cambio de catálogo sin logs.

### Verificación de compra

PASS en Railway para catálogo, fichas V09 y V12 visibles en listado, detalle [V09 Acrylic](https://thriving-respect-production-f9f8cb23.up.railway.app/prints/ver-48e004ccf57edada?variant=0b69af6b-f086-4d15-bf4e-c883a1b1de27&country=MX), 50 × 70 cm, 10 %, MXN 4,453.92, SKU WALL-0B69AF6B-F086-4D15-BF4E-C883A1B1DE27 y botón de checkout. Se retiró la única línea añadida. El selector de 5 % avisó que ajustaría otras opciones y pasó a A2 con marco blanco por MXN 3,659.02. No interpretar ese cambio como otro Acrylic. La simulación local de checkout conservó el importe 445392, SKU, variante y referencia del proveedor. No hubo pago. No se inspeccionaron manualmente todas las fichas anteriores.

### Diagnóstico reproducible

1. Ejecutar [auditoría base](../scripts/audit-wall-art-identity.sql) en lectura. Se repitieron las 9,112 filas de 1B con las mismas cinco cifras. El trigger está habilitado. No se volvió a instalar 20270126.
2. Ejecutar [detalle por grupo](../scripts/wall-art-groups.sql) y exportar un arreglo JSON. Usar Node 24 con `node scripts/classify-wall-art-groups.mjs < groups.json`. El grupo numérico solo identifica el corte. Comparar entre fechas mediante Artwork Print, proveedor, producto, UID y configuración. Las consultas de evidencia y las salidas contienen datos internos y no deben publicarse.
3. Ejecutar solo el SELECT de [plan comercial](../scripts/plan-wall-art-classification.sql). No contiene DML. Contrastar nuevamente cada ID y aprobación antes de un cambio futuro. No usar como orden automática de actualización.

| Diagnóstico de grupo | Grupos | Filas |
| --- | ---: | ---: |
| Mercados disjuntos, complementarias | 966 | 1932 |
| Configuración comercial repetida confirmada según campos comparados | 33 | 66 |
| Configuración divergente, diferencias de mockup | 33 | 69 |
| Revisión manual, solapamiento o evidencia insuficiente | 500 | 1472 |
| Diferenciación legítima adicional probada | 0 | 0 |
| Histórico con referencia directa de pedido encontrada | 0 | 0 |

Se comparan obra y versión, IDs, padres, SKU, URL por variante, medidas, bordes, papel, marco, perfil, orientación, disponibilidad configurada, libro, moneda, importes en unidades menores, aprobación, vigencia y estado. El informe incluye referencias de revisión de maestro y huellas del mockup y de assets. La igualdad de mercados y precios no implica equivalencia legal ni autorización para retirar una URL. Las 966 agrupaciones se distinguen por destino configurado, sin garantizar cotización ni compra. Las 33 repetidas requieren revisar diferencias editoriales del padre y enlaces externos. No hay evidencia para consolidar por defecto.

Hay 19 variantes referenciadas en espacios, plantillas o intentos de checkout. Las referencias directas se buscaron en JSON por variantId. Los carritos de prints locales de otros navegadores, enlaces compartidos, datos históricos sin ID y referencias externas no son observables. No se certifica ausencia de uso. Proteger SKU y URL incluso en los casos sin referencias encontradas.

### Clasificación comercial independiente

El plan propone agregar commercial_family a 5,260 variantes, 3,887 framed_fine_art y 1,373 poster. Retener 81 de las 5,341 candidatas iniciales, incluidas 51 sin Artwork Print vinculado, una sin correspondencia en la selección y 29 con UID flyers. Los flyers no se aceptan como nuevos pósteres. No se ocultan publicaciones existentes. Mantener aparte 3,539 variantes con identidad compartida, 147 sin cambios, 79 archivadas y seis manuales. El plan no cambia precio, costo, referencia de fabricación, padre, SKU, maestro, publicación, pedidos ni URL. La etiqueta ya puede resolverse desde el snapshot. Si se aprueba materializarla, comparar filtros, conteos y enlaces por mercado antes y después y renovar solo fichas y lotes afectados.

### Prevención en Studio

La lista de elegibles provenía de una lectura anterior. Un cambio de activación en otra pestaña podía conocerse recién al cotizar o guardar. La nueva revisión por lotes relee los formatos de la obra antes de continuar y guardar. Una selección inactiva, repetida, incompleta o conflictiva vuelve a configuración. Se puede excluir individualmente o conservar solo las nuevas. Al reabrir se informa cuántas selecciones quedaron fuera. El diagnóstico de V12 repitió 94 selecciones, 58 activas y 50 coincidencias. No se reactivaron especificaciones.

Los destinos faltantes se gestionan desde el padre con el flujo de cotización y habilitación existente. Nunca se copia automáticamente un precio de otro mercado. Para una configuración genuinamente nueva se conserva la creación de borradores actual. No se anexan automáticamente variantes a padres publicados. La validación previa mejora la selección, mientras que el trigger conserva la exclusión transaccional de carreras en saveWallArtDrafts.

La migración [20270127](../supabase/migrations/20270127_studio_missing_attributes.sql) es independiente del plan de reclasificación. Añade una RPC solo para servicio que permite al administrador confirmar un borrador individual sin precios activos o aprobados y con fuente activa. Solo inserta valores físicos ausentes de una lista cerrada del snapshot. No completa automáticamente la familia comercial ni modifica tamaños o bordes. Probar en staging aislado antes de habilitar la acción. No aplicada en producción. Para retirar la acción, revertir el código y en una migración aparte retirar la RPC sin borrar atributos.

### Gelato y mercados

MX/MXN, US/USD y SE/SEK tienen libros activos. Las matrices antiguas de Fine Art conservan cero candidatos aunque 106 fuentes activas pasaron la clasificación local. Framed Canvas tiene 702 configuraciones y 231 coincidencias dimensionales del corte anterior. No hay evidencia de venta habilitada para esas dos familias o Metal. Framed Fine Art tiene 3,014 variantes en MX y 2,168 en US con padre publicado, estado activo, país permitido y entrada de precio activa. Se pueden solapar. No hay evidencia equivalente en SE. Se encontraron cotizaciones históricas de tres UID MX y dos US en esta familia, ninguna vigente. Quince referencias con precio activo de MX y dos de US tienen mapping habilitado y asset asociado, lo que no certifica preparación de fabricación.

Metal sigue BLOCKED. Cero UID metallic en provider_catalog_variants y matrices sin candidatos. Con credencial autorizada ejecutar `node scripts/check-gelato-wall-art.mjs` en servidor aislado. Lee hasta 12 productos por familia, resuelve una muestra y consulta costos de fabricación y envío por mercado secuencialmente. Separar descubrimiento, tamaño compatible, costo cotizable, publicación comprable y validación de archivo. No publica ni fabrica.

### Worker

Estado idéntico al corte anterior, sin reserva, pendiente desde mounted-framed-posters offset 4450, 536 páginas, cinco errores. El panel muestra ahora catálogo, offset y reserva. No se modificó la programación. Validar CRON_SECRET y la base destino en un solo entorno. Usar una única tarea de Railway con solicitud POST autenticada al endpoint del entorno cada cinco minutos, o Vercel GET cuando esté operativo, nunca ambos. No incluir secretos en la URL ni en logs. Confirmar primero una sola ejecución manual de avance Gelato sobre la revisión existente. El endpoint general también avanza Prodigi. Verificar offset, recuentos y lease antes de programar. La reserva dura 90 s, usa SKIP LOCKED y token verificado al confirmar. Límite interno de página 25, timeout de proveedor 10 s, ruta 60 s. Respetar Retry-After y retroceso exponencial. Los límites efectivos de la cuenta no están verificados. Si vuelve a fallar, pausar el invocador, conservar checkpoint e inspeccionar logs y credencial. No promover la revisión parcial.

### Pruebas

201 pruebas Node, nueve de permisos en Bun y cuatro recorridos aislados de Studio en Chromium, ES móvil y EN escritorio para póster y enmarcado. El adaptador de navegador simula filas nuevas. Las ramas de conflicto y permisos se validan por separado. PGlite verificó la RPC con reparación, repetición y rechazo del padre publicado. ESLint, TypeScript y compilación local con variables ficticias, con avisos de lecturas externas no disponibles en prerender. Sin despliegue.

## Fase 4

Base f6738b9 con #166–168 integrados. El [laboratorio de #169](https://github.com/JosBeltran/jbu-art-app/pull/169) sigue separado. La proyección comercial agrega previewGeometry.visual con datos visuales normalizados. Se versionan solo las lecturas de variantes del listado y detalle. Sin cambios en almacenamiento, fabricación o esquema.

PhysicalSurface compone la imagen preparada dentro de WallArtMockup, RoomScene y las capas de WallSpace. Los recortes y bordes siguen a cargo de mockupAppearance. Se conserva el camino de fotos comerciales y la transición StableSceneImage. La cara permanece plana. La proyección lateral es ilustrativa y queda fuera de la medida comercial. Framed Canvas usa el exterior para escala y el frente para la imagen. El espacio residual tras descontar el perfil es una aproximación centrada, pendiente de verificar con sección real.

Chromium local comparó los componentes de main y la rama con los previews públicos preparados de Quantum Ruins V09 y un ambiente de 240 × 180 cm. Acrylic 500 × 700 × 4 mm sin fijaciones supuestas. Canvas thick con profundidad nominal de 40 mm y borde frontal del 10% ya incluido. Laterales blanco, negro o neutro ilustrativo. Falta reproducir el retorno espejado y confirmar wrapping real. Framed Canvas simulado con datos de catálogo de 400 × 500 mm y exterior 452 × 552 mm, perfil negro 14 × 32. Metal sintético de 3 mm cepillado horizontal. Comparación de tres capas en curaduría y controles Fine Art y Framed Poster sin diferencias de píxeles al alinear el origen. Estas pruebas de componentes no cubren navegación completa, WebXR ni exportación de curaduría.

206 pruebas Node de catálogo, geometría, caché y carrito, 11 Bun de curaduría, ESLint de archivos cambiados y TypeScript. Para repetir la geometría ejecutar `node --test lib/productCatalog/physicalView.test.js`. Comparar las mismas fuentes y el mismo ambiente a ambos lados, sin cambiar zoom ni bordes. Revisar en móvil y escritorio con datos desplegados en preview antes de integrar.

## Discovery sin filtro de papel

En Framed Poster de madera para MX, el punto de reanudación de 33 páginas incluía 825 registros de origen, 192 inactivos y 633 candidatos. Ocupaba 1,968,628 bytes frente al límite SQL de 2,000,000 por valor. Una proyección de 75 filas de muestra alcanzó 2,165,436 bytes. Falta el error de la petición exacta para verificar el corte en vivo.

Las matrices grandes se codifican en bloques gzip de 512 KiB de entrada. Si el paquete supera el presupuesto por fila, se guardan bloques por huella antes de escribir el índice. Se comprueba integridad al leer y se conservan los registros anteriores compatibles. Sin migraciones. El avance pendiente dura 15 minutos desde la última escritura y la matriz completa seis horas. Reintentar retoma el último avance vigente. Actualizar configuraciones solicita una búsqueda nueva.

La lista parcial admite filtros y bloquea selección y cotización hasta completar. Las respuestas de continuación incluyen diferencias si coincide la huella. Para matrices grandes se muestra la lista paginada y la cuadrícula vuelve al filtrar hasta 300 resultados si los ejes lo permiten. Verificar en preview MX y US sin papel ni formato, reanudar tras interrupción, comprobar SKU y bordes y comparar con 170 gsm. Sin publicar ni generar pedidos.

## Roadmap pendiente

- Fase 2B. Reconciliación pendiente de autorización y recuperación del índice desde checkpoint sin reiniciar.

- Fase 3. Fuentes oficiales Gelato y Prodigi, permisos, vinculación exacta, caché y fallback dinámico sin consultas de proveedor en navegación.
- Fase 4. Canvas, bastidores y profundidad, Framed Canvas, Acrylic y montaje, Metal y grano, marco y perfil, separación entre borde frontal y wrapping y dimensiones exteriores en ambientes calibrados.
- Fase 5. Filtros, selección sin cambios inesperados de familia, precios por mercado y curaduría.
- Fase 6. Validación integral de catálogo, checkout, orden, preparación y fabricación en entorno controlado.

## Prompt de continuidad

Continúa Wall Art Evolution con la validación en preview de Fase 4. Revisa el PR de superficies físicas y prueba V09 Acrylic, Canvas, Framed Canvas, papel y Metal aislado en móvil y escritorio. Verifica galería, cambios de variante, escala, curaduría multipieza y foto propia. Confirma montaje, wrapping y grano con evidencia antes de añadir detalles. Mantén independientes #169, reconciliación, validación comercial de Metal y recuperación del índice. Sin tocar producción, precios, maestros, SKU ni pedidos.
