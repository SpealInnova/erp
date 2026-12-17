-- Fase 7d (requisitos del cliente, fila 3.1), aprobada por el usuario el 2026-12-17. Lo que
-- el cliente pide en la cotización: técnico, comercial o contractual. Se guardan con la
-- cotización igual que sus ítems (se reemplazan al editarla y quedan en la foto de cada
-- versión), se ven en la ficha del proyecto y los técnicos de las cotizaciones aceptadas se
-- cargan como requisitos de entrada del expediente ("Cargar los de la cotización").
-- Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS cotizacion_requisitos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cotizacion_id INT UNSIGNED NOT NULL,
  tipo ENUM('tecnico', 'comercial', 'contractual') NOT NULL,
  descripcion VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_cotizacion_requisitos_cotizacion (cotizacion_id, tipo),
  CONSTRAINT fk_cotizacion_requisitos_cotizacion FOREIGN KEY (cotizacion_id)
    REFERENCES cotizaciones(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
