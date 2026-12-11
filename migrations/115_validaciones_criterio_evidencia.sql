-- Fase 6d (datos del FO-ID-001), aprobada por el usuario el 2026-12-10.
-- Validación (FO-ID-001, hoja Validación): criterio de aceptación, evidencia, responsable y
-- fecha. La liberación los pide; las validaciones que ya existen quedan sin dato. Aditiva y
-- reintentable.
ALTER TABLE validaciones
  ADD COLUMN IF NOT EXISTS criterio_aceptacion VARCHAR(255) NULL AFTER condicion_prueba,
  ADD COLUMN IF NOT EXISTS evidencia VARCHAR(255) NULL AFTER resultado,
  ADD COLUMN IF NOT EXISTS responsable_id INT UNSIGNED NULL AFTER evidencia,
  ADD COLUMN IF NOT EXISTS fecha DATE NULL AFTER responsable_id,
  ADD CONSTRAINT fk_validaciones_responsable FOREIGN KEY IF NOT EXISTS (responsable_id)
    REFERENCES usuarios(id);
