-- Solo datos (Fase 3b, aprobada el 2026-12-09): los equipos con expediente que ya existen
-- quedan en la versión 1, como sus expedientes. Reintentable.
UPDATE equipos
SET version_diseno = 1
WHERE expediente_id IS NOT NULL AND version_diseno IS NULL;
