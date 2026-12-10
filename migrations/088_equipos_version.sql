-- Fase 3b (aprobada el 2026-12-09): cada equipo fabricado guarda la versión del diseño con
-- la que se registró. Los históricos (sin expediente) no la tienen. Aditiva y reintentable.
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS version_diseno INT UNSIGNED NULL AFTER expediente_id;
