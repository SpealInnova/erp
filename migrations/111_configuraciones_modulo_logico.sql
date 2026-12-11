-- Fase 6d (módulo lógico), aprobada por el usuario el 2026-12-10.
-- Configuración del módulo lógico del equipo (FO-ID-001, hoja "Configuración módulo"): una por
-- expediente de diseño (por modelo). "aplica" dice si el equipo lleva módulo lógico; si lleva,
-- la liberación pide sus datos y el resultado conforme (src/dominio/moduloLogico.js).
-- Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS configuraciones_modulo_logico (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  expediente_id INT UNSIGNED NOT NULL,
  aplica ENUM('si', 'no') NULL,
  marca_modelo VARCHAR(150) NULL,
  version_hardware VARCHAR(100) NULL,
  version_software VARCHAR(100) NULL,
  archivo_programa VARCHAR(255) NULL,
  version_programa VARCHAR(100) NULL,
  responsable_id INT UNSIGNED NULL,
  fecha_carga DATE NULL,
  respaldo ENUM('si', 'no') NULL,
  respaldo_ubicacion VARCHAR(255) NULL,
  control_acceso ENUM('si', 'no') NULL,
  control_acceso_metodo VARCHAR(255) NULL,
  prueba_secuencia ENUM('si', 'no') NULL,
  prueba_registro VARCHAR(255) NULL,
  resultado ENUM('conforme', 'no_conforme') NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_configuraciones_modulo_logico_expediente (expediente_id),
  CONSTRAINT fk_configuraciones_modulo_logico_expediente FOREIGN KEY (expediente_id)
    REFERENCES expedientes_diseno(id),
  CONSTRAINT fk_configuraciones_modulo_logico_responsable FOREIGN KEY (responsable_id)
    REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
