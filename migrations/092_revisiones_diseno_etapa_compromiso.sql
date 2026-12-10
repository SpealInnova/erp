-- Fase 3b (aprobada el 2026-12-09): etapa revisada y fecha compromiso de cada revisión de
-- diseño (FO-ID-001, Revisión). Aditiva y reintentable.
ALTER TABLE revisiones_diseno
  ADD COLUMN IF NOT EXISTS etapa_revisada VARCHAR(30) NULL AFTER fecha,
  ADD COLUMN IF NOT EXISTS fecha_compromiso DATE NULL AFTER responsable_id;
