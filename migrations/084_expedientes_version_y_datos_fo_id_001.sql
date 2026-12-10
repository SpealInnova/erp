-- Fase 3b (trazabilidad del diseño), aprobada por el usuario el 2026-12-09.
-- Versión numerada del diseño (sube con cada cambio aprobado; lo existente queda en 1),
-- capacidad nominal y tecnología (FO-ID-001, Identificación) y las restricciones de una
-- liberación con restricciones (FO-ID-001, Liberación). Aditiva y reintentable.
ALTER TABLE expedientes_diseno
  ADD COLUMN IF NOT EXISTS capacidad_nominal VARCHAR(100) NULL AFTER modelo,
  ADD COLUMN IF NOT EXISTS tecnologia VARCHAR(50) NULL AFTER capacidad_nominal,
  ADD COLUMN IF NOT EXISTS version_diseno INT UNSIGNED NOT NULL DEFAULT 1 AFTER estado_liberacion,
  ADD COLUMN IF NOT EXISTS restricciones_liberacion TEXT NULL AFTER version_diseno;
