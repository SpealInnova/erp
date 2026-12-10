-- Fase 6a (gestión de riesgos), aprobada por el usuario el 2026-12-10.
-- Resultado de la lista de revisión pre-liberación (FO-ID-010), quién lo fijó y cuándo.
-- "aprobada" es requisito para liberar como Aprobado. Aditiva y reintentable.
ALTER TABLE expedientes_diseno
  ADD COLUMN IF NOT EXISTS resultado_preliberacion
    ENUM('aprobada', 'aprobada_con_restricciones', 'no_aprobada', 'requiere_acciones') NULL
    AFTER restricciones_liberacion,
  ADD COLUMN IF NOT EXISTS preliberacion_por INT UNSIGNED NULL AFTER resultado_preliberacion,
  ADD COLUMN IF NOT EXISTS preliberacion_en DATETIME NULL AFTER preliberacion_por,
  ADD CONSTRAINT fk_expedientes_preliberacion_por FOREIGN KEY IF NOT EXISTS (preliberacion_por)
    REFERENCES usuarios(id);
