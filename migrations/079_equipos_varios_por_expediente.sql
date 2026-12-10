-- Fase 3a (aprobada el 2026-12-09): el expediente es del modelo y puede tener varios
-- equipos fabricados (cada uno con su serial). Reintentable.
ALTER TABLE equipos DROP INDEX IF EXISTS uq_equipos_expediente;
