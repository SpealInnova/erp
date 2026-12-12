-- Fase 6e (módulo lógico), aprobada por el usuario el 2026-12-12.
-- Aprobación del módulo lógico por el Director de Operaciones y Producción (FO-ID-001, hoja
-- "Configuración módulo"): quién y cuándo. Cambiar la configuración o las pruebas la borra.
-- Aditiva y reintentable.
ALTER TABLE configuraciones_modulo_logico
  ADD COLUMN IF NOT EXISTS aprobado_por INT UNSIGNED NULL AFTER resultado,
  ADD COLUMN IF NOT EXISTS aprobado_en DATETIME NULL AFTER aprobado_por,
  ADD CONSTRAINT fk_configuraciones_modulo_logico_aprobado_por
    FOREIGN KEY IF NOT EXISTS (aprobado_por) REFERENCES usuarios(id);
