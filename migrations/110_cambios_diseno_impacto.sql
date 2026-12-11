-- Fase 6c (evaluación de impacto de los cambios), aprobada por el usuario el 2026-12-10.
-- Respuestas a las preguntas de evaluación de impacto de cada cambio (FO-ID-001, hoja
-- Cambios), una fila por pregunta. Las preguntas viven en src/dominio/impactoCambio.js.
-- Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS cambios_diseno_impacto (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cambio_id INT UNSIGNED NOT NULL,
  pregunta VARCHAR(40) NOT NULL,
  respuesta ENUM('si', 'no') NULL,
  observaciones VARCHAR(500) NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_cambios_diseno_impacto (cambio_id, pregunta),
  CONSTRAINT fk_cambios_diseno_impacto_cambio FOREIGN KEY (cambio_id)
    REFERENCES cambios_diseno(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
