-- Fase 7b (FAT por criterios), aprobada por el usuario el 2026-12-16.
-- Protocolo de cada prueba FAT: una fila por requisito de entrada y por validación del
-- expediente del equipo, con copia del criterio y del valor esperado al momento de la prueba,
-- el valor medido y si cumple ("no_aplica" pide observaciones). El resultado de la FAT lo
-- calcula el ERP (dominio/fatCriterios.js); las FAT anteriores no tienen filas.
-- Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS pruebas_fat_criterios (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  prueba_fat_id INT UNSIGNED NOT NULL,
  origen ENUM('requisito', 'validacion') NOT NULL,
  origen_id INT UNSIGNED NOT NULL,
  criterio VARCHAR(255) NOT NULL,
  valor_esperado VARCHAR(255) NULL,
  criterio_aceptacion VARCHAR(255) NULL,
  valor_medido VARCHAR(255) NULL,
  cumple ENUM('si', 'no', 'no_aplica') NOT NULL,
  observaciones VARCHAR(500) NULL,
  created_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pruebas_fat_criterios_origen (prueba_fat_id, origen, origen_id),
  CONSTRAINT fk_pruebas_fat_criterios_prueba FOREIGN KEY (prueba_fat_id)
    REFERENCES pruebas_fat(id),
  CONSTRAINT fk_pruebas_fat_criterios_created_by FOREIGN KEY (created_by)
    REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
