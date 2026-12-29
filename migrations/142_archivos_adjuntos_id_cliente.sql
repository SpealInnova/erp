-- Fase 8a: código que genera el celular para cada foto (fotos tomadas sin conexión que se
-- suben al volver la señal): si la misma foto llega dos veces, se guarda una. Las anteriores
-- quedan en NULL. Aditiva y reintentable.
ALTER TABLE archivos_adjuntos
  ADD COLUMN IF NOT EXISTS id_cliente CHAR(36) NULL AFTER subido_por,
  ADD UNIQUE KEY IF NOT EXISTS uq_archivos_adjuntos_id_cliente (id_cliente);
