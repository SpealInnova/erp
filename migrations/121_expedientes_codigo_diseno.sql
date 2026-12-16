-- Fase 7b (identificación del diseño), aprobada por el usuario el 2026-12-16.
-- Código del diseño (FO-ID-001, Identificación): identifica el diseño junto con el modelo y la
-- versión ("código · modelo · Rev. N"). Único sin distinguir mayúsculas (collation _ci); varios
-- NULL se permiten. Texto libre hasta que SPEAL entregue su esquema de códigos. Liberar lo
-- exige; los expedientes ya liberados pueden recibirlo una vez. Aditiva y reintentable.
ALTER TABLE expedientes_diseno
  ADD COLUMN IF NOT EXISTS codigo_diseno VARCHAR(40) NULL AFTER modelo,
  ADD UNIQUE KEY IF NOT EXISTS uq_expedientes_codigo_diseno (codigo_diseno);
