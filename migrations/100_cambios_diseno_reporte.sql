-- Fase 4 (aprobada el 2026-12-10): el cambio de diseño que nace de una falla en campo guarda
-- el reporte de servicio de origen. Aditiva y reintentable.
ALTER TABLE cambios_diseno
  ADD COLUMN IF NOT EXISTS reporte_servicio_id INT UNSIGNED NULL AFTER version_nueva,
  ADD KEY IF NOT EXISTS idx_cambios_diseno_reporte (reporte_servicio_id),
  ADD CONSTRAINT fk_cambios_diseno_reporte FOREIGN KEY IF NOT EXISTS (reporte_servicio_id)
    REFERENCES reportes_servicio_tecnico(id);
