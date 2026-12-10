-- Almacén (FO-AM-001): un ítem por código, de las hojas MATERIALES, EQUIPOS y
-- HERRAMIENTA del formato, más los gases. La cantidad y el costo promedio solo
-- cambian con los movimientos (066); costo sin IVA (promedio ponderado).
-- Aprobada por el usuario el 2026-12-04 (Fase 2a).
CREATE TABLE IF NOT EXISTS inventario_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tipo ENUM('material', 'equipo', 'herramienta', 'gas') NOT NULL,
  codigo VARCHAR(40) NOT NULL,
  categoria VARCHAR(100) NULL,
  descripcion VARCHAR(255) NOT NULL,
  marca VARCHAR(100) NULL,
  unidad VARCHAR(30) NOT NULL,
  estado VARCHAR(50) NULL,
  area VARCHAR(50) NULL,
  bloque VARCHAR(50) NULL,
  nivel VARCHAR(50) NULL,
  stock_minimo DECIMAL(12,2) NULL,
  cantidad DECIMAL(12,2) NOT NULL DEFAULT 0,
  prestada DECIMAL(12,2) NOT NULL DEFAULT 0,
  costo_promedio DECIMAL(14,2) NOT NULL DEFAULT 0,
  novedad VARCHAR(255) NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_inventario_items_codigo (codigo),
  KEY idx_inventario_items_tipo (tipo, deleted_at),
  CONSTRAINT fk_inventario_items_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id),
  CONSTRAINT fk_inventario_items_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
