-- Fase 3b (aprobada el 2026-12-09): una línea de requisición que sale de la BOM guarda la
-- versión del diseño con la que se pidió. Aditiva y reintentable.
ALTER TABLE requisicion_items
  ADD COLUMN IF NOT EXISTS version_diseno INT UNSIGNED NULL AFTER bom_item_id;
