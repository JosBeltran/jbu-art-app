# Plantillas públicas de curaduría

## Estado
La aplicación requiere la migración de plantillas en Supabase. La validación con sesión Admin y datos de producción sigue pendiente.

## Experiencia
- Mis curadurías conserva los registros privados. Admin abre una curaduría y al cerrar puede marcar “Publicar también como plantilla compartible”.
- La plantilla es una instantánea separada; incluye fuente de obra, escena, posiciones, medidas, bordes y variantes. Una foto propia requiere consentimiento explícito para hacerla pública.
- /curation/{id} abre el editor con toda la selección. El fondo muestra la escena con un enlace al print. El guardado usa un UUID nuevo y el propietario que fija Supabase mediante la sesión, no la identidad de la plantilla.
- Solo Admin verificado mediante el JWT y is_jbu_admin puede publicar o retirar sus plantillas. El servidor verifica también la propiedad del registro privado de origen. Retirar una plantilla no borra curadurías ni copias.
- Facebook recibe metadata SSR y un JPEG 1200×630 de la escena completa, sin precios ni controles. La exportación usa geometría y proyecciones del editor y imágenes reales, no AI. Una imagen sin decodificar o sin permisos CORS cancela publicación.
- Comprar conserva el flujo y la validación de precios actuales. Productos retirados no pueden publicarse como una plantilla nueva; al abrir una plantilla antigua el editor conserva los estados de indisponibilidad existentes.

## Comprobaciones
13 pruebas aisladas: identidad nueva, configuración íntegra, permisos, propiedad, consentimiento de foto y dimensiones de imagen. Ensayo real de WallSpace en 1280×1800 ES y 390×1800 EN: dos piezas restauradas, guardar sin editar genera ID distinto, imagen 1200×630, entrada sin selección y enlace de contexto. Autenticación y escritura simuladas en este ensayo; camino autenticado de producción UNVERIFIED. tsgo --noEmit pasa; lint sin errores, dos avisos de img nativo por preservar URL exacta de escena.

## Activación requerida (solo herramienta de migración)
Aplicar la migración al proyecto de Supabase correspondiente. No hay acceso directo para anon/authenticated: el servidor solo devuelve DTO de plantillas publicadas y nunca creador ni registro privado de origen.

La migración versionada es [20270113_curation_templates.sql](../supabase/migrations/20270113_curation_templates.sql).

Después: probar con Admin real publicación y readback de created_by, intentar owner alternativo (debe ignorarse), abrir sin sesión, guardar copia con sesión, comprobar identidad de copia y plantilla intacta, retirar plantilla y comprobar 404 de página/imagen. Publicar en Vercel y comprobar HTML servido y Facebook Sharing Debugger. No asegurar que Facebook ya muestra el resultado antes de esas comprobaciones.
