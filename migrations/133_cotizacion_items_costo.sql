-- Fase 7d (costo y margen de la cotización, filas 2.5 y 2.6), aprobada por el usuario el
-- 2026-12-17. Costo unitario estimado, sin IVA, de cada ítem: con él se calcula el margen
-- (dominio/margenCotizacion.js) y pasar a aprobación lo exige en todos los ítems. Las
-- cotizaciones anteriores quedan sin costo (NULL): el auditor las muestra en D22.a. Aditiva y
-- reintentable.
ALTER TABLE cotizacion_items
  ADD COLUMN IF NOT EXISTS costo_unitario DECIMAL(12,2) NULL AFTER valor_unitario;
