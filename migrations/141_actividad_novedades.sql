-- Fase 8a: novedades que reporta el operario en su tarea (falta material, material dañado o
-- no conforme, herramienta o equipo, plano o instrucción, seguridad u otra), con fotos en
-- archivos_adjuntos (tabla 'actividad_novedades'). detiene: la tarea quedó detenida (se
-- cierra el periodo de trabajo abierto). Producción la responde y la marca atendida.
-- registrada_en: hora del celular; recibida_en: hora de llegada. id_cliente: código del
-- celular, para no duplicarla si se envía dos veces. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS actividad_novedades (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actividad_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NOT NULL,
  tipo ENUM('falta_material', 'material_no_conforme', 'herramienta', 'plano_instruccion',
    'seguridad', 'otra') NOT NULL,
  descripcion VARCHAR(1000) NOT NULL,
  detiene TINYINT(1) NOT NULL DEFAULT 0,
  registrada_en DATETIME NOT NULL,
  recibida_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  id_cliente CHAR(36) NULL,
  respuesta VARCHAR(1000) NULL,
  atendida_por INT UNSIGNED NULL,
  atendida_en DATETIME NULL,
  UNIQUE KEY uq_actividad_novedades_id_cliente (id_cliente),
  KEY idx_actividad_novedades_actividad (actividad_id),
  KEY idx_actividad_novedades_atendida (atendida_en),
  CONSTRAINT fk_actividad_novedades_actividad FOREIGN KEY (actividad_id)
    REFERENCES proyecto_actividades(id),
  CONSTRAINT fk_actividad_novedades_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_actividad_novedades_atendida_por FOREIGN KEY (atendida_por)
    REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
