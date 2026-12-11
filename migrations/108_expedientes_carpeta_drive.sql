-- Fase 6b (archivos del expediente), aprobada por el usuario el 2026-12-10.
-- Carpeta de Drive del expediente ("EXP-… modelo", dentro de DRIVE_FOLDER_ID): se crea con el
-- primer archivo. Aditiva y reintentable.
ALTER TABLE expedientes_diseno
  ADD COLUMN IF NOT EXISTS drive_folder_id VARCHAR(100) NULL AFTER preliberacion_en;
