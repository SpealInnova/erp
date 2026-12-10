-- Kardex del almacén (hoja REGISTRO Entradas - Salidas del FO-AM-001). No se
-- edita ni se borra: los errores se corrigen con un ajuste. Cada fila guarda el
-- saldo en almacén y el costo promedio que dejó. Un préstamo (solo
-- herramientas) lleva lo devuelto; la devolución apunta a su préstamo.
-- Aprobada por el usuario el 2026-12-04 (Fase 2a).
CREATE TABLE IF NOT EXISTS inventario_movimientos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_id INT UNSIGNED NOT NULL,
  tipo ENUM('entrada', 'salida', 'ajuste', 'prestamo', 'devolucion') NOT NULL,
  fecha DATE NOT NULL,
  cantidad DECIMAL(12,2) NOT NULL,
  costo_unitario DECIMAL(14,2) NOT NULL DEFAULT 0,
  saldo DECIMAL(12,2) NOT NULL,
  costo_promedio DECIMAL(14,2) NOT NULL,
  proyecto_id INT UNSIGNED NULL,
  entregado_a_id INT UNSIGNED NULL,
  entregado_a VARCHAR(150) NULL,
  prestamo_id INT UNSIGNED NULL,
  devolucion_prevista DATE NULL,
  devuelto DECIMAL(12,2) NOT NULL DEFAULT 0,
  observaciones VARCHAR(500) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_inventario_mov_item (item_id, id),
  KEY idx_inventario_mov_proyecto (proyecto_id),
  KEY idx_inventario_mov_tipo (tipo, fecha),
  CONSTRAINT fk_inventario_mov_item FOREIGN KEY (item_id) REFERENCES inventario_items(id),
  CONSTRAINT fk_inventario_mov_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos(id),
  CONSTRAINT fk_inventario_mov_entregado_a FOREIGN KEY (entregado_a_id) REFERENCES usuarios(id),
  CONSTRAINT fk_inventario_mov_prestamo FOREIGN KEY (prestamo_id) REFERENCES inventario_movimientos(id),
  CONSTRAINT fk_inventario_mov_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
