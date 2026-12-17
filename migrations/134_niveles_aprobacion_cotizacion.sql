-- Fase 7d (aprobación comercial por nivel, filas 2.5 y 2.6), aprobada por el usuario el
-- 2026-12-17. Los niveles de aprobación también son de las cotizaciones. Un nivel de
-- cotización aplica si se cumple cualquiera de sus condiciones: el total con IVA llega a su
-- monto, algún ítem tiene un descuento mayor a descuento_desde (%) o el margen (si se conoce)
-- queda por debajo de margen_hasta (%); la aprueba el cargo del nivel de mayor monto que aplique
-- (dominio/nivelesAprobacion.js). En los niveles de OC los dos límites quedan en NULL.
-- Aditiva y reintentable.
ALTER TABLE niveles_aprobacion
  MODIFY documento ENUM('orden_compra', 'cotizacion') NOT NULL,
  ADD COLUMN IF NOT EXISTS descuento_desde DECIMAL(5,2) NULL AFTER monto_desde,
  ADD COLUMN IF NOT EXISTS margen_hasta DECIMAL(5,2) NULL AFTER descuento_desde;
