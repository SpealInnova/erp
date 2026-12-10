-- Fase 3b (aprobada el 2026-12-09): el área receptora sale de una lista cerrada (clave en
-- "area"; area_receptora queda como el texto anterior), el método de transferencia
-- (FO-ID-001, Transferencia) y quién confirmó que la recibió y cuándo. Aditiva y reintentable.
ALTER TABLE transferencias
  ADD COLUMN IF NOT EXISTS area VARCHAR(30) NULL AFTER area_receptora,
  ADD COLUMN IF NOT EXISTS metodo VARCHAR(40) NULL AFTER area,
  ADD COLUMN IF NOT EXISTS recibido_por INT UNSIGNED NULL AFTER cumple,
  ADD COLUMN IF NOT EXISTS recibido_en DATETIME NULL AFTER recibido_por,
  ADD CONSTRAINT fk_transferencias_recibido_por FOREIGN KEY IF NOT EXISTS (recibido_por)
    REFERENCES usuarios(id);
