-- Fase 2b (compras conectadas), aprobada por el usuario el 2026-12-04.
-- La entrada que deja una recepción apunta a ella y a su línea de la OC; la
-- salida que entrega una requisición, a su línea. Lo recibido y lo entregado se
-- suman de aquí. Aditiva y reintentable.
ALTER TABLE inventario_movimientos
  ADD COLUMN IF NOT EXISTS recepcion_id INT UNSIGNED NULL AFTER prestamo_id,
  ADD COLUMN IF NOT EXISTS orden_compra_item_id INT UNSIGNED NULL AFTER recepcion_id,
  ADD COLUMN IF NOT EXISTS requisicion_item_id INT UNSIGNED NULL AFTER orden_compra_item_id,
  ADD CONSTRAINT fk_inventario_mov_recepcion FOREIGN KEY IF NOT EXISTS (recepcion_id)
    REFERENCES recepciones_oc(id),
  ADD CONSTRAINT fk_inventario_mov_oc_item FOREIGN KEY IF NOT EXISTS (orden_compra_item_id)
    REFERENCES orden_compra_items(id),
  ADD CONSTRAINT fk_inventario_mov_requisicion_item FOREIGN KEY IF NOT EXISTS (requisicion_item_id)
    REFERENCES requisicion_items(id);
