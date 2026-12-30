-- Fase 8a-3: atrasos que reporta el operario en su tarea, con la causa (las 7 de la Fase 7a), la
-- justificación escrita (obligatoria) y la fecha de fin que propone. Un supervisor de producción o
-- el responsable de la etapa decide: aplazar, reasignar, suspender hasta una fecha o rechazar
-- (estado). registrado_en: hora del celular; recibido_en: hora de llegada. id_cliente: código del
-- celular, para no duplicarlo si se envía dos veces sin conexión. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS actividad_atrasos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actividad_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NOT NULL,
  causa ENUM('cliente', 'proveedor', 'diseno', 'produccion', 'logistica', 'interna', 'otra')
    NOT NULL,
  justificacion VARCHAR(1000) NOT NULL,
  fecha_fin_propuesta DATE NOT NULL,
  registrado_en DATETIME NOT NULL,
  recibido_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sin_conexion TINYINT(1) NOT NULL DEFAULT 0,
  id_cliente CHAR(36) NULL,
  estado ENUM('reportado', 'aplazada', 'reasignada', 'suspendida', 'rechazado')
    NOT NULL DEFAULT 'reportado',
  respuesta VARCHAR(1000) NULL,
  decidido_por INT UNSIGNED NULL,
  decidido_en DATETIME NULL,
  UNIQUE KEY uq_actividad_atrasos_id_cliente (id_cliente),
  KEY idx_actividad_atrasos_actividad (actividad_id, estado),
  KEY idx_actividad_atrasos_estado (estado),
  CONSTRAINT fk_actividad_atrasos_actividad FOREIGN KEY (actividad_id)
    REFERENCES proyecto_actividades(id),
  CONSTRAINT fk_actividad_atrasos_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_actividad_atrasos_decidido_por FOREIGN KEY (decidido_por)
    REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
