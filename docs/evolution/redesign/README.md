# Evolución artística · ficha unificada

Esta revisión sustituye el diseño del commit 2752f48. En una familia pública, ArtworkDetailClient elige Explorer en lugar del diseño tradicional. Una obra sin familia conserva su ficha. La imagen ocupa el 62 % de las dos columnas. El navegador de imágenes pasa a ser el lienzo principal al elegir Mapa de evolución.

| Flujo real | Escritorio | Móvil 390 × 844 |
|---|---|---|
| Memento Pop I, original | [Ver](original.png) | [Ver](original-mobile.png) |
| Estado V04 | [Ver](state.png) | [Ver](state-mobile.png) |
| Mapa con V04 seleccionado | [Ver](map.png) | [Ver](map-mobile.png) |
| Print de Neural Universe V03 | [Ver](print.png) | [Ver](print-mobile.png) |
| Entrada desde ese print | [Ver](neural.png) | [Ver](neural-mobile.png) |
| Selección de V02 | [Ver](neural-state.png) | [Ver](neural-state-mobile.png) |
| Configurador de V02 | [Ver](other.png) | [Ver](other-mobile.png) |

## Selección y comercio

La selección es el SKU público de entrada o el parámetro state si identifica un estado histórico de la familia. view=evolution activa el mapa. El historial nativo permite volver sin recargar las fichas al alternar estados históricos. Al ir de una versión al original se usa la navegación de App Router para recuperar las operaciones del original con su contexto de sesión. fromPrint y source mantienen el regreso a la variante de entrada. Compartir un estado apunta a su ruta canónica con el mercado e idioma cuando se comparte desde otra ficha.

La misma selección alimenta galería, información, indicadores, precio y procedencia. Las líneas siguen únicamente version_parent_id, los números representan el orden editorial. Al abrir un estado consultado bajo demanda, el enlace al archivo permite cargar toda su procedencia y discusiones en su propia URL. Los controles de propiedad pertenecen al original. Impulso comunitario monta sus widgets al abrirlo. Las acciones de pago, ofertas y subasta reutilizan el bloque existente. La acción de evolución sale del acordeón de configuración del print.

El precio desde es el mínimo del índice comercial del país. Se valida una presentación representativa con el motor de mercado. El configurador puede abrir con otro precio según la presentación predeterminada. En V02 el mínimo era $1,283.02 MXN y se abrió un lienzo de $2,456.34 MXN. No se simularon compras ni se alteró la configuración.

## Rendimiento frente a 2752f48

Next dev local, Supabase en lectura, MX y español. Se descartó el primer GET de cada URL y se midieron cinco respuestas HTML completas por ruta. Percentil por rango más próximo, p95 igual al máximo con esta muestra. Bytes sin comprimir, mediana. No extrapolar a tráfico de campaña.

| Ruta | p50 ms antes → después | p95 ms antes → después | Bytes antes → después |
|---|---:|---:|---:|
| Memento Pop I | 1746 → 1412 | 2337 → 2115 | 163227 → 147645 |
| V04 | 1213 → 1250 | 1330 → 1355 | 147618 → 134919 |
| Neural Universe | 1423 → 1137 | 2289 → 1699 | 152363 → 135330 |

Chrome en perfiles aislados, escritorio 1440 × 960 y móvil emulado. Desde navegación hasta DOMContentLoaded en ms. Solicitudes observadas 900 ms después de aparecer el enlace comercial. Incluye el runtime de desarrollo. Se bloquearon analítica externa y pagos.

| Medida | Escritorio antes → después | Móvil antes → después |
|---|---:|---:|
| DOMContentLoaded, última ejecución | 3750 → 6530 | 1709 → 2513 |
| HTTP iniciales | 114 → 106 | 106 → 105 |
| Rutas API iniciales | 6 → 6 | 6 → 6 |
| HTTP tras cinco selecciones | 118 → 117 | 110 → 113 |
| Clic hasta ficha textual p50 ms | 261 → 374 | 272 → 260 |
| Clic hasta ficha textual p95 ms | 345 → 426 | 345 → 376 |

La ejecución de capturas del rediseño registró 2727 y 1846 ms de DOMContentLoaded. La variación entre corridas impide concluir una mejora de carga del navegador. El tiempo de clic incluye el desplazamiento de Playwright y la sincronización de URL. No mide la decodificación final. Secuencia V04, V09, V03, V09, V04. En ambas versiones se hicieron tres lecturas HTTP de estado, ninguna en las dos revisitas. No hubo llamadas a Gelato ni Prodigi. Fuentes de Explorer, EvolutionMap y evolutionMap juntas pasaron de 14079 a 18409 bytes y de 5292 a 6551 gzip. No se midió el bundle neto de producción.

## SQL, caché y límites

Por inspección, el tramo de lectura de obra y procedencia con eventos pasa de cinco consultas a tres en el camino satisfactorio. Se suprimen dos lecturas públicas repetidas. Sin eventos pasa de tres a dos. La segunda lectura pública se conserva sólo como contingencia si falla la lectura de servidor. El número total de sentencias internas por navegación no se instrumentó. El mapa sigue usando una RPC de familia por ficha. El detalle elegido conserva tres lecturas con las métricas integradas en la proyección. EXPLAIN ANALYZE BUFFERS sobre una consulta equivalente de ficha y métricas de V02 dio 4,207 ms y cero bloques temporales escritos.

Las peticiones de estado comienzan al seleccionar el nodo y comparten promesa por URL en la instancia. Una respuesta tardía sólo actualiza su propio registro. Los errores se pueden reintentar. Los precios siguen separados por mercado y moneda. El servidor agrupa peticiones simultáneas iguales y reutiliza public-print-detail con sus invalidaciones actuales. Sin nuevas tablas, migraciones, proveedores ni descarga general de variantes.

## Verificación y pendientes

Ejecutar node --test tests/evolutionMap.test.mjs y node tests/evolutionExplorer.browser.cjs con Playwright disponible y servidor local en EVOLUTION_BASE. Las seis pruebas de estructura y los dos tamaños en Chrome pasaron. El escenario comprueba título único, ausencia de la ficha anterior, selección por URL, persistencia entre modos, Atrás, ruta de print y una obra sin versiones.

Antes de aprobar, repetir en build aislado con trazas SQL por petición, LCP, transferencia real y concurrencia. Revisar la latencia de navegación en escritorio, iOS físico y tema oscuro. ESLint mantiene 27 errores en ArtworkDetailClient.tsx frente a 28 previos. El resto de módulos de aplicación revisados pasó. No se ejecutó un despliegue.
