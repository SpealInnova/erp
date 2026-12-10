-- Fase 2c (BOM con ítems), aprobada por el usuario el 2026-12-04.
-- Lista de materiales del expediente de diseño: cada línea es un ítem del
-- inventario (inventario_item_id; descripción y unidad las pone el inventario)
-- o un material nuevo sin código (descripción y unidad a mano; toma el código
-- cuando Compras lo compra). Cantidad por equipo. Con el expediente liberado,
-- cada cambio cita el cambio de diseño aprobado (cambio_id). Reintentable.
CREATE TABLE IF NOT EXISTS bom_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  expediente_id INT UNSIGNED NOT NULL,
  inventario_item_id INT UNSIGNED NULL,
  descripcion VARCHAR(255) NULL,
  unidad VARCHAR(30) NULL,
  cantidad DECIMAL(10, 2) NOT NULL,
  observaciones VARCHAR(255) NULL,
  cambio_id INT UNSIGNED NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  KEY idx_bom_items_expediente (expediente_id, deleted_at),
  CONSTRAINT fk_bom_items_expediente FOREIGN KEY (expediente_id) REFERENCES expedientes_diseno(id),
  CONSTRAINT fk_bom_items_inventario FOREIGN KEY (inventario_item_id) REFERENCES inventario_items(id),
  CONSTRAINT fk_bom_items_cambio FOREIGN KEY (cambio_id) REFERENCES cambios_diseno(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
