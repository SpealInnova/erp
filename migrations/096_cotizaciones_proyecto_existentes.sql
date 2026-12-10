-- Solo datos (Fase 4, aprobada el 2026-12-10): la cotización de origen de un proyecto queda
-- ligada a él. Si es origen de varios proyectos no se puede decidir sola: queda sin proyecto
-- ("por revisar", D1.e del auditor). Reintentable.
UPDATE cotizaciones c
JOIN (
  SELECT cotizacion_id, MIN(id) AS proyecto_id
  FROM proyectos
  WHERE deleted_at IS NULL AND cotizacion_id IS NOT NULL
  GROUP BY cotizacion_id
  HAVING COUNT(*) = 1
) p ON p.cotizacion_id = c.id
SET c.proyecto_id = p.proyecto_id
WHERE c.proyecto_id IS NULL;
