-- Fase 7c (niveles de aprobación de OC por monto), aprobada por el usuario el 2026-12-16.
-- Cada nivel dice desde qué monto (total con IVA) aplica y qué cargo aprueba; la OC la
-- aprueba el cargo del nivel de mayor monto que no pase su total (dominio/
-- nivelesAprobacion.js). La 7d suma los límites de las cotizaciones. Los configuran solo el
-- admin y el Gerente General (configurar_aprobaciones). Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS niveles_aprobacion (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  documento ENUM('orden_compra') NOT NULL,
  monto_desde DECIMAL(16,2) NOT NULL,
  cargo VARCHAR(100) NOT NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  KEY idx_niveles_aprobacion_documento (documento, deleted_at, monto_desde),
  CONSTRAINT fk_niveles_aprobacion_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id),
  CONSTRAINT fk_niveles_aprobacion_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
