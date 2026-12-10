-- Fase 6a (gestión de riesgos), aprobada por el usuario el 2026-12-10.
-- Lista de revisión de riesgos pre-liberación (FO-ID-010). De sus 13 criterios, 8 los
-- calcula el ERP; aquí se guardan los 5 que se marcan a mano (una fila por criterio).
-- El resultado de la lista va en el expediente (107). Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS preliberacion_criterios (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  expediente_id INT UNSIGNED NOT NULL,
  criterio VARCHAR(40) NOT NULL,
  cumple ENUM('si', 'no', 'no_aplica') NULL,
  evidencia VARCHAR(255) NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_preliberacion_criterio (expediente_id, criterio),
  CONSTRAINT fk_preliberacion_criterios_expediente FOREIGN KEY (expediente_id)
    REFERENCES expedientes_diseno(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
