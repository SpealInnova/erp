-- Fase 3a (expediente por modelo), aprobada por el usuario el 2026-12-09.
-- Qué modelos lleva cada proyecto y cuántos equipos de cada uno. El expediente de
-- diseño es del modelo y se reutiliza en otros proyectos; cada equipo fabricado
-- queda en el registro de equipos con su serial. Reintentable.
CREATE TABLE IF NOT EXISTS proyecto_modelos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  proyecto_id INT UNSIGNED NOT NULL,
  expediente_id INT UNSIGNED NOT NULL,
  cantidad INT UNSIGNED NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  KEY idx_proyecto_modelos_proyecto (proyecto_id, deleted_at),
  KEY idx_proyecto_modelos_expediente (expediente_id, deleted_at),
  CONSTRAINT fk_proyecto_modelos_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos(id),
  CONSTRAINT fk_proyecto_modelos_expediente FOREIGN KEY (expediente_id)
    REFERENCES expedientes_diseno(id),
  CONSTRAINT fk_proyecto_modelos_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
