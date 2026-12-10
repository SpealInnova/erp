-- Fase 6a (gestión de riesgos), aprobada por el usuario el 2026-12-10.
-- Plan de gestión de riesgos (FO-ID-009): uno por expediente de diseño (por modelo).
-- etapas_cubiertas guarda las claves separadas por comas (src/dominio/gestionRiesgos.js).
-- Lo aprueba alguien con aprobar_diseno distinto de quien lo creó; editarlo borra la
-- aprobación. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS planes_gestion_riesgos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  expediente_id INT UNSIGNED NOT NULL,
  uso_previsto TEXT NULL,
  mal_uso_previsible TEXT NULL,
  responsable_id INT UNSIGNED NULL,
  fecha_elaboracion DATE NULL,
  equipo_participante VARCHAR(500) NULL,
  etapas_cubiertas VARCHAR(255) NULL,
  metodo_analisis VARCHAR(30) NULL,
  metodo_otro VARCHAR(100) NULL,
  criterios_aceptabilidad TEXT NULL,
  criterio_residual_global TEXT NULL,
  fuentes_posproduccion TEXT NULL,
  registros_requeridos TEXT NULL,
  aprobado_por INT UNSIGNED NULL,
  aprobado_en DATETIME NULL,
  created_by INT UNSIGNED NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  UNIQUE KEY uq_planes_gestion_riesgos_expediente (expediente_id),
  CONSTRAINT fk_planes_gestion_riesgos_expediente FOREIGN KEY (expediente_id)
    REFERENCES expedientes_diseno(id),
  CONSTRAINT fk_planes_gestion_riesgos_responsable FOREIGN KEY (responsable_id)
    REFERENCES usuarios(id),
  CONSTRAINT fk_planes_gestion_riesgos_aprobado_por FOREIGN KEY (aprobado_por)
    REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
