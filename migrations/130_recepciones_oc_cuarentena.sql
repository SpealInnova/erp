-- Fase 7c (fila 5.6): una fila por cada línea recibida de un ítem que requiere inspección.
-- No entra al kardex al recibir: queda en cuarentena (cuenta como recibida para la OC, no
-- está disponible). Calidad decide una vez cuánto acepta y cuánto rechaza (con motivo); lo
-- aceptado entra al kardex al neto sin IVA (movimiento_id) y lo rechazado vuelve a quedar
-- pendiente en la OC y por devolver al proveedor (dominio/cuarentena.js). Aditiva y
-- reintentable.
CREATE TABLE IF NOT EXISTS recepciones_oc_cuarentena (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  recepcion_id INT UNSIGNED NOT NULL,
  orden_compra_item_id INT UNSIGNED NOT NULL,
  inventario_item_id INT UNSIGNED NOT NULL,
  cantidad DECIMAL(12,2) NOT NULL,
  costo_unitario DECIMAL(14,2) NOT NULL,
  cantidad_aceptada DECIMAL(12,2) NULL,
  cantidad_rechazada DECIMAL(12,2) NULL,
  motivo_rechazo VARCHAR(500) NULL,
  observaciones VARCHAR(500) NULL,
  decidido_por INT UNSIGNED NULL,
  decidido_en DATETIME NULL,
  movimiento_id INT UNSIGNED NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cuarentena_oc_item (orden_compra_item_id),
  KEY idx_cuarentena_item (inventario_item_id, decidido_en),
  KEY idx_cuarentena_pendiente (decidido_en, created_at),
  CONSTRAINT fk_cuarentena_recepcion FOREIGN KEY (recepcion_id) REFERENCES recepciones_oc(id),
  CONSTRAINT fk_cuarentena_oc_item FOREIGN KEY (orden_compra_item_id)
    REFERENCES orden_compra_items(id),
  CONSTRAINT fk_cuarentena_item FOREIGN KEY (inventario_item_id) REFERENCES inventario_items(id),
  CONSTRAINT fk_cuarentena_decidido_por FOREIGN KEY (decidido_por) REFERENCES usuarios(id),
  CONSTRAINT fk_cuarentena_movimiento FOREIGN KEY (movimiento_id)
    REFERENCES inventario_movimientos(id),
  CONSTRAINT fk_cuarentena_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
