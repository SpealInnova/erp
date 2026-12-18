ALTER TABLE auditoria
  ADD COLUMN hash_anterior CHAR(64) NULL AFTER datos_nuevos,
  ADD COLUMN hash CHAR(64) NULL AFTER hash_anterior,
  ADD UNIQUE KEY uq_auditoria_hash_anterior (hash_anterior);
