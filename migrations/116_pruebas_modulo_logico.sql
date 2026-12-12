-- Fase 6e (módulo lógico), aprobada por el usuario el 2026-12-12.
-- Pruebas de funciones del módulo lógico (FO-ID-001, hoja "Configuración módulo"): una fila por
-- función del formato (arranque, ciclo PSA, parada, falla de alimentación, alarmas y
-- recuperación). El método y el resultado esperado son los del formato
-- (src/dominio/moduloLogico.js); aquí van el resultado obtenido y si cumple.
-- Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS pruebas_modulo_logico (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  expediente_id INT UNSIGNED NOT NULL,
  funcion VARCHAR(40) NOT NULL,
  resultado_obtenido VARCHAR(255) NULL,
  cumple ENUM('si', 'no') NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_pruebas_modulo_logico_funcion (expediente_id, funcion),
  CONSTRAINT fk_pruebas_modulo_logico_expediente FOREIGN KEY (expediente_id)
    REFERENCES expedientes_diseno(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
