-- Fase 8a-3: ausencias de los operarios (vacaciones, incapacidad, cita médica, calamidad, permiso,
-- capacitación u otra). origen: 'solicitud' (el operario, "No disponible", queda solicitada) o
-- 'registro' (un supervisor de producción, Talento Humano o SST; queda aprobada). Las aprobadas
-- descuentan la capacidad del operario (disponibilidad, ocupado hasta, carga y utilización). El
-- soporte (foto o PDF) va en archivos_adjuntos con la tabla 'ausencias' y solo lo ven el operario,
-- Talento Humano y SST. desde y hasta: fecha y hora. id_cliente: código del celular, para no
-- duplicarla si se envía dos veces sin conexión. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS ausencias (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  usuario_id INT UNSIGNED NOT NULL,
  tipo ENUM('vacaciones', 'incapacidad', 'cita_medica', 'calamidad', 'permiso', 'capacitacion',
    'otra') NOT NULL,
  desde DATETIME NOT NULL,
  hasta DATETIME NOT NULL,
  justificacion VARCHAR(1000) NOT NULL,
  origen ENUM('solicitud', 'registro') NOT NULL,
  estado ENUM('solicitada', 'aprobada', 'rechazada', 'anulada') NOT NULL,
  respuesta VARCHAR(1000) NULL,
  decidido_por INT UNSIGNED NULL,
  decidido_en DATETIME NULL,
  id_cliente CHAR(36) NULL,
  registrado_en DATETIME NOT NULL,
  recibido_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by INT UNSIGNED NOT NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_ausencias_id_cliente (id_cliente),
  KEY idx_ausencias_usuario (usuario_id, desde, hasta),
  KEY idx_ausencias_estado (estado),
  CONSTRAINT fk_ausencias_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_ausencias_decidido_por FOREIGN KEY (decidido_por) REFERENCES usuarios(id),
  CONSTRAINT fk_ausencias_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id),
  CONSTRAINT fk_ausencias_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
