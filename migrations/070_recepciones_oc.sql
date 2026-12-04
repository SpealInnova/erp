-- Recepción en almacén de lo comprado en una OC (Fase 2b, aprobada por el
-- usuario el 2026-12-04). Cada línea recibida es una entrada del kardex que
-- apunta a esta recepción y a su línea de la OC (071). No se edita.
CREATE TABLE IF NOT EXISTS recepciones_oc (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  orden_compra_id INT UNSIGNED NOT NULL,
  fecha DATE NOT NULL,
  documento_proveedor VARCHAR(60) NULL,
  observaciones VARCHAR(500) NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_recepciones_oc_orden (orden_compra_id, id),
  CONSTRAINT fk_recepciones_oc_orden FOREIGN KEY (orden_compra_id) REFERENCES ordenes_compra(id),
  CONSTRAINT fk_recepciones_oc_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
