-- Fase 3b (aprobada el 2026-12-09): la verificación se liga a su requisito de entrada por id,
-- no por el nombre. requisito_verificado queda con el nombre (y en las anteriores, con el
-- texto que se escribió). Aditiva y reintentable.
ALTER TABLE verificaciones
  ADD COLUMN IF NOT EXISTS requisito_id INT UNSIGNED NULL AFTER expediente_id,
  ADD KEY IF NOT EXISTS idx_verificaciones_requisito (requisito_id),
  ADD CONSTRAINT fk_verificaciones_requisito FOREIGN KEY IF NOT EXISTS (requisito_id)
    REFERENCES requisitos_entrada(id);
