-- Fase 3a (aprobada el 2026-12-09): fecha de fabricación de cada equipo (FO-ID-001,
-- Identificación del producto). Reintentable.
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS fecha_fabricacion DATE NULL AFTER modelo;
