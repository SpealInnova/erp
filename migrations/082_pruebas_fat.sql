-- Fase 3a (aprobada el 2026-12-09): prueba FAT de cada equipo fabricado. Repetir la
-- prueba es otra fila; cuenta la última. Para pasar a Logística, todos los equipos
-- del proyecto la tienen conforme. Reintentable.
CREATE TABLE IF NOT EXISTS pruebas_fat (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  equipo_id INT UNSIGNED NOT NULL,
  fecha DATE NOT NULL,
  resultado ENUM('conforme', 'no_conforme') NOT NULL,
  responsable_id INT UNSIGNED NOT NULL,
  observaciones TEXT NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  KEY idx_pruebas_fat_equipo (equipo_id, deleted_at),
  CONSTRAINT fk_pruebas_fat_equipo FOREIGN KEY (equipo_id) REFERENCES equipos(id),
  CONSTRAINT fk_pruebas_fat_responsable FOREIGN KEY (responsable_id) REFERENCES usuarios(id),
  CONSTRAINT fk_pruebas_fat_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
