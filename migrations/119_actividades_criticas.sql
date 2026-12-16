-- Fase 7a (actividades críticas y causas de retraso), aprobada por el usuario el 2026-12-15.
-- es_critica: finalizarla exige al menos una evidencia y la aprobación de otra persona
-- (aprobada_por/aprobada_en); mientras tanto queda 'por_aprobar' (estado es VARCHAR(20)).
-- causa_retraso: por qué se finalizó después de su fecha de fin (dominio/actividadesCriticas.js).
-- Aditiva y reintentable.
ALTER TABLE proyecto_actividades
  ADD COLUMN IF NOT EXISTS es_critica TINYINT(1) NOT NULL DEFAULT 0 AFTER origen,
  ADD COLUMN IF NOT EXISTS aprobada_por INT UNSIGNED NULL AFTER completada_en,
  ADD COLUMN IF NOT EXISTS aprobada_en DATETIME NULL AFTER aprobada_por,
  ADD COLUMN IF NOT EXISTS causa_retraso
    ENUM('cliente', 'proveedor', 'diseno', 'produccion', 'logistica', 'interna', 'otra') NULL
    AFTER aprobada_en,
  ADD COLUMN IF NOT EXISTS causa_retraso_detalle VARCHAR(500) NULL AFTER causa_retraso,
  ADD CONSTRAINT fk_proyecto_actividades_aprobada_por
    FOREIGN KEY IF NOT EXISTS (aprobada_por) REFERENCES usuarios(id);
