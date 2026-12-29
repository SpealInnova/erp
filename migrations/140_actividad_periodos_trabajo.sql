-- Fase 8a: periodos de trabajo de una actividad (Iniciar abre uno; Pausar, una novedad que
-- detiene la tarea o Finalizar lo cierran). El tiempo trabajado es la suma de los periodos.
-- inicio y fin son la hora del celular (puede haberse registrado sin conexión), limitada en
-- el servidor (dominio/tiempoTrabajado.js): no futura, no de hace más de 7 días ni anterior al
-- periodo previo; recibido_en y cerrado_en, la hora en que llegaron. id_cliente / id_cliente_fin: el código que genera el celular para
-- iniciar y para cerrar; si llega dos veces, cuenta una (envíos repetidos sin conexión).
-- Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS actividad_periodos_trabajo (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actividad_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NOT NULL,
  inicio DATETIME NOT NULL,
  fin DATETIME NULL,
  id_cliente CHAR(36) NULL,
  id_cliente_fin CHAR(36) NULL,
  sin_conexion TINYINT(1) NOT NULL DEFAULT 0,
  recibido_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cerrado_en DATETIME NULL,
  UNIQUE KEY uq_periodos_trabajo_id_cliente (id_cliente),
  UNIQUE KEY uq_periodos_trabajo_id_cliente_fin (id_cliente_fin),
  KEY idx_periodos_trabajo_actividad (actividad_id, fin),
  KEY idx_periodos_trabajo_usuario (usuario_id, inicio),
  CONSTRAINT fk_periodos_trabajo_actividad FOREIGN KEY (actividad_id)
    REFERENCES proyecto_actividades(id),
  CONSTRAINT fk_periodos_trabajo_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
