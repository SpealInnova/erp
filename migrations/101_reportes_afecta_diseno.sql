-- Fase 4 (aprobada el 2026-12-10): si la falla del reporte afecta el diseño del modelo
-- (1: se crea un cambio propuesto en el expediente; 0: no). NULL = sin decidir (reportes
-- anteriores). Aditiva y reintentable.
ALTER TABLE reportes_servicio_tecnico
  ADD COLUMN IF NOT EXISTS afecta_diseno TINYINT(1) NULL AFTER recomendaciones;
