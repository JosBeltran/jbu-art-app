# Framed Canvas en Gelato

El frente se deriva del primer formato del UID y su orientación. Las medidas exteriores del marco se conservan para visualización. La envoltura incluye todo el material extra por lado, incluido el sangrado. Solo admite perfiles simétricos con una sola cara imprimible.

## Activación

1. Aplicar 20270208_framed_canvas_profiles.sql en una base aislada después de la migración de identidad y la cola de Canvas. No se incluyen valores de producción.
2. Actualizar el worker antes de activar reglas y desplegar la aplicación compatible. El worker antiguo siempre generaba blanco. No habilitar perfiles mientras exista una aplicación anterior que envíe el frente directamente.
3. Obtener de Gelato la confirmación escrita del perfil, margen total por lado, área imprimible y resolución mínima. Si varía por tamaño, mercado o color, no activar la regla común. Guardar una regla por combinación en gelato_framed_canvas_profiles mediante administración restringida. profile y stretcher son los códigos literales del UID, allowance_mm está en mm, edge es white o mirror, min_source_dpi es el mínimo de origen, evidence identifica la confirmación, verified_at registra la fecha y enabled controla la activación.
4. Verificar en el Backoffice las medidas, validar la pieza, preparar los archivos Canvas y revisar el resultado privado antes de crear manualmente un borrador. Una revisión o regla nueva cambia la clave del archivo. Los borradores anteriores no cambian automáticamente.
5. Desactivar la regla para detener nuevas preparaciones y envíos con ese perfil. Conservar los derivados y la tabla al revertir. No usar versiones anteriores para enviar Framed Canvas.

Consulta de cobertura sin escrituras:

```sql
select * from public.gelato_framed_canvas_plans(array(
  select distinct external_variant_id from public.provider_product_mappings
  where provider_code='gelato' and external_variant_id like 'framed_canvas_%'
));
```

Los valores de las pruebas son sintéticos. No extrapolar las medidas del canvas sin marco. Para incorporar otra orientación, el UID y el frente de Discovery deben coincidir. La imagen se extiende sin recortar ni interpolar el frente. El JPEG se recodifica en sRGB.
