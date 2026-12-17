-- Fase 7d: el nivel con el que arrancan las cotizaciones, igual a lo de hoy: desde $0 las
-- aprueba el Gerente Comercial (antes, el permiso fijo aprobar_cotizacion). Cuando SPEAL
-- entregue los límites de descuento, margen y monto se agrega un nivel más alto. Solo datos;
-- reintentable (no se inserta si ya hay niveles de cotización).
INSERT INTO niveles_aprobacion (documento, monto_desde, cargo)
SELECT 'cotizacion', 0, 'Gerente Comercial' FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM niveles_aprobacion n WHERE n.documento = 'cotizacion' AND n.deleted_at IS NULL
);
