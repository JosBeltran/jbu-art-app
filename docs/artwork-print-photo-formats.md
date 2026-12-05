# Formatos de fotografía en Artwork Prints

En **Preparar archivos → Generar desde una imagen**, los tamaños se agrupan por familia. Se puede marcar cada tamaño o la familia completa. Los accesos rápidos de A2 y A1 siguen disponibles.

| Formato incorporado al generador | Código | Medidas físicas |
| --- | --- | --- |
| 20 × 30 cm | `20X30CM` | 200 × 300 mm |
| 30 × 45 cm | `30X45CM` | 300 × 450 mm |
| 40 × 60 cm | `40X60CM` | 400 × 600 mm |
| 60 × 90 cm | `60X90CM` | 600 × 900 mm |
| 50 × 50 cm | `50X50CM` | 500 × 500 mm |
| 70 × 70 cm | `70X70CM` | 700 × 700 mm |
| 60 × 80 cm | `60X80CM` | 600 × 800 mm |
| 40 × 50 cm | `40X50CM` | 400 × 500 mm |
| 40 × 80 cm | `40X80CM` | 400 × 800 mm |

El selector también incluye los formatos existentes A4 a A0, 30 × 30 cm, 30 × 40 cm, 50 × 70 cm y 12 × 16 in. El tamaño imperial conserva sus 304.8 × 406.4 mm. Se mantiene la orientación automática según la fuente y se puede elegir vertical u horizontal para el papel rectangular. El papel cuadrado conserva una sola orientación. En un lote mixto, el ajuste de orientación se aplica únicamente al papel rectangular.

La selección no inicia procesamiento. Cada acción de preview o generación lee la fuente una vez por lote, valida el plan y procesa los tamaños en secuencia. Los lotes de más de nueve tamaños usan miniaturas de revisión más compactas, sin cambiar las dimensiones del preview guardado ni del maestro. Los modos de ajuste, los bordes, la resolución efectiva y las opciones de 150, 240 y 300 DPI usan el flujo existente. El guardado de solo preview crea un borrador y permite completar el maestro privado posteriormente. Para archivos que ya contienen el borde, usar **Subir preview y maestro ya preparados**, que valida el papel y el encuadre sin añadir otro margen.

La migración `20270111_artwork_print_photo_formats.sql` incorpora al registro de Supabase los tres códigos que faltaban y enlaza las revisiones al mismo registro. Debe aplicarse antes de habilitar en producción el guardado de esos formatos. Las fichas con orientación conocida se distinguen por orientación al buscar revisiones equivalentes. Las fichas históricas sin orientación siguen requiriendo una selección explícita para reemplazarlas.

Product Studio sigue cruzando las dimensiones y la orientación con el catálogo local de Gelato o Prodigi. Por ejemplo, un 40 × 50 cm no corresponde a un 16 × 20 in. La coincidencia física por sí sola no confirma disponibilidad por país, papel, producto o marco. Preparar y guardar una presentación no consulta proveedores ni crea variantes comerciales. No se verificó la disponibilidad de estos tamaños en las cuentas de proveedor.

## Validación

Las pruebas cubren la paridad de dimensiones entre JavaScript y Supabase, un lote de nueve previews con una lectura de fuente por acción, los modos y resoluciones existentes, los bordes, el ajuste proporcional, las revisiones y la ausencia de nuevos productos. También codifican maestros de 60 × 90 cm y 70 × 70 cm a 300 DPI y verifican que un archivo preparado conserva el borde que ya incluye.
