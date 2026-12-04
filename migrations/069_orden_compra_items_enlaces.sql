-- Fase 2b (compras conectadas), aprobada por el usuario el 2026-12-04.
-- Cada línea de la OC apunta a su línea de requisición (sin enlace solo los
-- cargos adicionales, como el flete: no inventariables) y lleva el código del
-- inventario, el descuento y el IVA en porcentaje. Las OC que ya existen quedan
-- sin enlaces y con descuento e IVA en 0: su valor no cambia. Reintentable.
ALTER TABLE orden_compra_items
  ADD COLUMN IF NOT EXISTS requisicion_item_id INT UNSIGNED NULL AFTER orden_compra_id,
  ADD COLUMN IF NOT EXISTS inventario_item_id INT UNSIGNED NULL AFTER requisicion_item_id,
  ADD COLUMN IF NOT EXISTS no_inventariable TINYINT(1) NOT NULL DEFAULT 0 AFTER inventario_item_id,
  ADD COLUMN IF NOT EXISTS descuento_pct DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER precio_unitario,
  ADD COLUMN IF NOT EXISTS iva_pct DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER descuento_pct,
  ADD CONSTRAINT fk_oc_items_requisicion_item FOREIGN KEY IF NOT EXISTS (requisicion_item_id)
    REFERENCES requisicion_items(id),
  ADD CONSTRAINT fk_oc_items_inventario FOREIGN KEY IF NOT EXISTS (inventario_item_id)
    REFERENCES inventario_items(id);
