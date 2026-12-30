-- Fase 8a-3 (atrasos, ausencias y corrección de tiempos), migraciones confirmadas por el usuario el
-- 2026-12-30. Suspender una tarea "hasta una fecha" (decisión de un supervisor de producción, con o
-- sin un atraso reportado): mientras hoy sea anterior a suspendida_hasta, la tarea no se trabaja
-- (Iniciar y Finalizar dan 409), no cuenta vencida ni en riesgo y vuelve sola ese día, con aviso.
-- suspension_motivo: la respuesta del supervisor; suspendida_por y suspendida_en: quién y cuándo.
-- Al pasar la fecha los datos quedan como historial. Aditiva y reintentable.
ALTER TABLE proyecto_actividades
  ADD COLUMN IF NOT EXISTS suspendida_hasta DATE NULL AFTER equipo_id,
  ADD COLUMN IF NOT EXISTS suspension_motivo VARCHAR(1000) NULL AFTER suspendida_hasta,
  ADD COLUMN IF NOT EXISTS suspendida_por INT UNSIGNED NULL AFTER suspension_motivo,
  ADD COLUMN IF NOT EXISTS suspendida_en DATETIME NULL AFTER suspendida_por,
  ADD CONSTRAINT fk_proyecto_actividades_suspendida_por
    FOREIGN KEY IF NOT EXISTS (suspendida_por) REFERENCES usuarios(id);
