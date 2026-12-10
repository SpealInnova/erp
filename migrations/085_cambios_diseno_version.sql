-- Fase 3b (aprobada el 2026-12-09): la versión del diseño que deja cada cambio aprobado.
-- Los cambios aprobados antes de la 3b quedan sin versión. Aditiva y reintentable.
ALTER TABLE cambios_diseno ADD COLUMN IF NOT EXISTS version_nueva INT UNSIGNED NULL AFTER estado;
