-- Fase 6c (evaluación de impacto de los cambios), aprobada por el usuario el 2026-12-10.
-- Datos de la evaluación de impacto de cada cambio (FO-ID-001, hoja Cambios): documentos
-- afectados, riesgo afectado (opcional) y si requiere verificación y validación. Las
-- respuestas a las preguntas van en cambios_diseno_impacto (110). Los cambios que ya existen
-- quedan sin dato. Aditiva y reintentable.
ALTER TABLE cambios_diseno
  ADD COLUMN IF NOT EXISTS documentos_afectados TEXT NULL AFTER motivo,
  ADD COLUMN IF NOT EXISTS riesgo_id INT UNSIGNED NULL AFTER documentos_afectados,
  ADD COLUMN IF NOT EXISTS requiere_verificacion ENUM('si', 'no') NULL AFTER riesgo_id,
  ADD COLUMN IF NOT EXISTS requiere_validacion ENUM('si', 'no') NULL AFTER requiere_verificacion,
  ADD CONSTRAINT fk_cambios_diseno_riesgo FOREIGN KEY IF NOT EXISTS (riesgo_id)
    REFERENCES riesgos_diseno(id);
