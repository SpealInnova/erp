-- Fase 2b (compras conectadas), aprobada por el usuario el 2026-12-04.
-- Una línea de requisición es un ítem del inventario (inventario_item_id), un
-- servicio o compra no inventariable (no_inventariable = 1) o un material nuevo
-- sin código (ninguno de los dos: la OC le pone el código). Las líneas que ya
-- existen quedan sin código. Aditiva y reintentable.
ALTER TABLE requisicion_items
  ADD COLUMN IF NOT EXISTS inventario_item_id INT UNSIGNED NULL AFTER requisicion_id,
  ADD COLUMN IF NOT EXISTS no_inventariable TINYINT(1) NOT NULL DEFAULT 0 AFTER inventario_item_id,
  ADD CONSTRAINT fk_requisicion_items_inventario FOREIGN KEY IF NOT EXISTS (inventario_item_id)
    REFERENCES inventario_items(id);
