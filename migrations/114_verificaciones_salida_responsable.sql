-- Fase 6d (datos del FO-ID-001), aprobada por el usuario el 2026-12-10.
-- Verificación (FO-ID-001, hoja Verificación): la salida relacionada (opcional, una salida del
-- mismo expediente), el responsable y la fecha. La liberación pide responsable y fecha; las
-- verificaciones que ya existen quedan sin dato. Aditiva y reintentable.
ALTER TABLE verificaciones
  ADD COLUMN IF NOT EXISTS salida_id INT UNSIGNED NULL AFTER requisito_verificado,
  ADD COLUMN IF NOT EXISTS responsable_id INT UNSIGNED NULL AFTER evidencia,
  ADD COLUMN IF NOT EXISTS fecha DATE NULL AFTER responsable_id,
  ADD CONSTRAINT fk_verificaciones_salida FOREIGN KEY IF NOT EXISTS (salida_id)
    REFERENCES salidas_diseno(id),
  ADD CONSTRAINT fk_verificaciones_responsable FOREIGN KEY IF NOT EXISTS (responsable_id)
    REFERENCES usuarios(id);
