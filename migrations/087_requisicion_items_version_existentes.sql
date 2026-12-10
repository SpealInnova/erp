-- Solo datos (Fase 3b, aprobada el 2026-12-09): las líneas de la BOM ya pedidas quedan en la
-- versión 1, como sus expedientes. Reintentable.
UPDATE requisicion_items
SET version_diseno = 1
WHERE bom_item_id IS NOT NULL AND version_diseno IS NULL;
