-- Fase 3a (aprobada el 2026-12-09): varios equipos por expediente. La llave foránea
-- fk_equipos_expediente necesita un índice propio antes de quitar el único (079).
ALTER TABLE equipos ADD INDEX IF NOT EXISTS idx_equipos_expediente (expediente_id);
