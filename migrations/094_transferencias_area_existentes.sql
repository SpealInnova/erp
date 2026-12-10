-- Solo datos (Fase 3b, aprobada el 2026-12-09): toma el área de la lista cuando el texto
-- anterior coincide (la intercalación de la base no distingue mayúsculas ni tildes). Lo que
-- no coincide queda sin área ("por revisar"); el texto se conserva en area_receptora.
-- Las claves son las de AREAS_TRANSFERENCIA en src/dominio/trazabilidadDiseno.js. Reintentable.
UPDATE transferencias
SET area = CASE TRIM(area_receptora)
  WHEN 'Producción' THEN 'produccion'
  WHEN 'Compras' THEN 'compras'
  WHEN 'Calidad' THEN 'calidad'
  WHEN 'Servicio técnico' THEN 'servicio_tecnico'
  WHEN 'Comercial' THEN 'comercial'
  WHEN 'Mantenimiento' THEN 'mantenimiento'
  WHEN 'Almacén' THEN 'almacen'
END
WHERE area IS NULL AND area_receptora IS NOT NULL AND TRIM(area_receptora) <> '';
