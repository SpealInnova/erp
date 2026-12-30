-- Fase 8a-3: el operario pide corregir un periodo de trabajo (por ejemplo, uno que olvidó pausar),
-- con el nuevo inicio y el nuevo fin y la justificación. Un supervisor de producción o el
-- responsable de la etapa lo aprueba o lo rechaza; al aprobarlo se actualiza el periodo (los datos
-- anteriores quedan en la auditoría). recibido_en: cuándo llegó la solicitud. id_cliente: código
-- del celular, para no duplicarla si se envía dos veces sin conexión. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS periodo_correcciones (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  periodo_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NOT NULL,
  inicio_propuesto DATETIME NOT NULL,
  fin_propuesto DATETIME NOT NULL,
  justificacion VARCHAR(1000) NOT NULL,
  estado ENUM('solicitada', 'aprobada', 'rechazada') NOT NULL DEFAULT 'solicitada',
  respuesta VARCHAR(1000) NULL,
  decidido_por INT UNSIGNED NULL,
  decidido_en DATETIME NULL,
  id_cliente CHAR(36) NULL,
  recibido_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_periodo_correcciones_id_cliente (id_cliente),
  KEY idx_periodo_correcciones_periodo (periodo_id, estado),
  KEY idx_periodo_correcciones_estado (estado),
  CONSTRAINT fk_periodo_correcciones_periodo FOREIGN KEY (periodo_id)
    REFERENCES actividad_periodos_trabajo(id),
  CONSTRAINT fk_periodo_correcciones_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_periodo_correcciones_decidido_por FOREIGN KEY (decidido_por)
    REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
