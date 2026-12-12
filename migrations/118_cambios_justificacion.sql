-- Fase 6e (cambios de diseño), aprobada por el usuario el 2026-12-12.
-- Justificación técnica y registro de observaciones del cambio (FO-ID-001, hoja Cambios).
-- Aprobar un cambio exige la justificación (src/dominio/impactoCambio.js); las observaciones
-- son opcionales. Los cambios aprobados antes quedan sin dato (D17 del auditor).
-- Aditiva y reintentable.
ALTER TABLE cambios_diseno
  ADD COLUMN IF NOT EXISTS justificacion_tecnica TEXT NULL AFTER requiere_validacion,
  ADD COLUMN IF NOT EXISTS observaciones TEXT NULL AFTER justificacion_tecnica;
