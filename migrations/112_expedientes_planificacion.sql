-- Fase 6d (planificación), aprobada por el usuario el 2026-12-10.
-- Planificación del diseño (FO-ID-001, hoja Planificación): responsable, fecha de inicio de
-- la documentación y los 4 textos. Los expedientes nuevos traen los textos del formato
-- (src/dominio/plantillaFoId001.js); los que ya existen quedan sin dato y la pantalla ofrece
-- "Usar los del FO-ID-001". Aditiva y reintentable.
ALTER TABLE expedientes_diseno
  ADD COLUMN IF NOT EXISTS responsable_planificacion_id INT UNSIGNED NULL
    AFTER responsable_diseno_id,
  ADD COLUMN IF NOT EXISTS fecha_inicio_documentacion DATE NULL
    AFTER responsable_planificacion_id,
  ADD COLUMN IF NOT EXISTS motivo_documentacion TEXT NULL AFTER fecha_inicio_documentacion,
  ADD COLUMN IF NOT EXISTS etapas_aplicables TEXT NULL AFTER motivo_documentacion,
  ADD COLUMN IF NOT EXISTS recursos_requeridos TEXT NULL AFTER etapas_aplicables,
  ADD COLUMN IF NOT EXISTS criterios_aceptacion_generales TEXT NULL AFTER recursos_requeridos,
  ADD CONSTRAINT fk_expedientes_diseno_responsable_planificacion
    FOREIGN KEY IF NOT EXISTS (responsable_planificacion_id) REFERENCES usuarios(id);
