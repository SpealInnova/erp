-- Fase 2c (BOM con ítems), aprobada por el usuario el 2026-12-04.
-- Una línea de requisición puede venir de una línea de la BOM (bom_item_id); un
-- material fuera de la BOM, en un proyecto que tiene BOM, lleva su motivo. Las
-- líneas que ya existen quedan sin enlace y sin motivo. Aditiva y reintentable.
ALTER TABLE requisicion_items
  ADD COLUMN IF NOT EXISTS bom_item_id INT UNSIGNED NULL AFTER no_inventariable,
  ADD COLUMN IF NOT EXISTS motivo_fuera_bom VARCHAR(255) NULL AFTER unidad,
  ADD KEY IF NOT EXISTS idx_requisicion_items_bom (bom_item_id),
  ADD CONSTRAINT fk_requisicion_items_bom FOREIGN KEY IF NOT EXISTS (bom_item_id)
    REFERENCES bom_items(id);
