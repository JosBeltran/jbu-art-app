# Plantillas públicas de curaduría

## Estado
Preparado para revisión. NO activar en main antes de crear la tabla con la herramienta de migración y comprobar una publicación con sesión Admin real. La herramienta de migración no pudo provisionar la capacidad requerida el 7 de diciembre de 2026. Ninguna curaduría existente fue publicada o modificada.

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
Aplicar este esquema antes de integrar la rama. No hay acceso directo para anon/authenticated: el servidor solo devuelve DTO de plantillas publicadas y nunca creador ni registro privado de origen.

```sql
CREATE TABLE public.curation_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 created_by uuid NOT NULL,
 source_space_id uuid REFERENCES public.saved_curated_spaces(id) ON DELETE SET NULL,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
 composition jsonb NOT NULL CHECK (jsonb_typeof(composition)='object' AND octet_length(composition::text)<=65536),
 photo_data text CHECK (photo_data IS NULL OR (octet_length(photo_data)<=4194330 AND photo_data LIKE 'data:image/jpeg;base64,%')),
 preview_data text NOT NULL CHECK (octet_length(preview_data)<=900000 AND preview_data LIKE 'data:image/jpeg;base64,%'),
 published boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.curation_templates TO service_role;
ALTER TABLE public.curation_templates ENABLE ROW LEVEL SECURITY;
CREATE INDEX curation_templates_creator_idx ON public.curation_templates(created_by,created_at DESC);
CREATE INDEX curation_templates_source_idx ON public.curation_templates(source_space_id);
CREATE OR REPLACE FUNCTION public.touch_curation_template() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END; $$;
REVOKE ALL ON FUNCTION public.touch_curation_template() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER curation_templates_updated BEFORE UPDATE ON public.curation_templates FOR EACH ROW EXECUTE FUNCTION public.touch_curation_template();
```

Después: probar con Admin real publicación y readback de created_by, intentar owner alternativo (debe ignorarse), abrir sin sesión, guardar copia con sesión, comprobar identidad de copia y plantilla intacta, retirar plantilla y comprobar 404 de página/imagen. Publicar en Vercel y comprobar HTML servido y Facebook Sharing Debugger. No asegurar que Facebook ya muestra el resultado antes de esas comprobaciones.
