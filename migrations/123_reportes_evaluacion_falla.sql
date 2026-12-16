-- Fase 7b (falla evaluada), aprobada por el usuario el 2026-12-16.
-- Evaluación técnica de la falla antes de decidir si va a diseño: causa, análisis y quién la
-- hizo (permiso evaluar_falla). Solo la causa 'diseno' lleva la falla al expediente
-- (afecta_diseno pasa a calcularse de la causa). Los reportes anteriores quedan sin
-- evaluación. Aditiva y reintentable.
ALTER TABLE reportes_servicio_tecnico
  ADD COLUMN IF NOT EXISTS causa_falla
    ENUM('diseno', 'fabricacion', 'instalacion', 'operacion', 'desgaste',
         'componente_proveedor', 'otra') NULL AFTER afecta_diseno,
  ADD COLUMN IF NOT EXISTS analisis_falla TEXT NULL AFTER causa_falla,
  ADD COLUMN IF NOT EXISTS evaluado_por INT UNSIGNED NULL AFTER analisis_falla,
  ADD COLUMN IF NOT EXISTS evaluado_en DATETIME NULL AFTER evaluado_por,
  ADD CONSTRAINT fk_reportes_servicio_evaluado_por
    FOREIGN KEY IF NOT EXISTS (evaluado_por) REFERENCES usuarios(id);
