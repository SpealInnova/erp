-- Fase 7c: la salida del almacén de una requisición de mantenimiento o administrativa
-- guarda su centro de costo (la de proyecto guarda el proyecto). Aditiva y reintentable.
ALTER TABLE inventario_movimientos
  ADD COLUMN IF NOT EXISTS centro_costo_id INT UNSIGNED NULL AFTER proyecto_id,
  ADD CONSTRAINT fk_inventario_mov_centro_costo FOREIGN KEY IF NOT EXISTS (centro_costo_id)
    REFERENCES centros_costo(id);
