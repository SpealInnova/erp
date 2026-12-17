-- Fase 7c (tipo de requisición y centro de costo, fila 5.2), aprobada por el usuario el
-- 2026-12-16. Centros de costo de las requisiciones que no son de un proyecto (reposición,
-- mantenimiento y administrativa) y de sus salidas del almacén. Los administra el Director
-- Administrativo y Financiero (permiso gestionar_centros_costo); no se eliminan, se
-- desactivan. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS centros_costo (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(20) NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_centros_costo_codigo (codigo),
  CONSTRAINT fk_centros_costo_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id),
  CONSTRAINT fk_centros_costo_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
