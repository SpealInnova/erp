-- Fase 7c: el nivel con el que arranca el ERP, igual a lo de hoy: desde $0 las OC las
-- aprueba el Director Administrativo y Financiero. Solo datos; reintentable (no se inserta
-- si ya hay niveles de OC).
INSERT INTO niveles_aprobacion (documento, monto_desde, cargo)
SELECT 'orden_compra', 0, 'Director Administrativo y Financiero' FROM DUAL
WHERE NOT EXISTS (
  SELECT 1 FROM niveles_aprobacion n WHERE n.documento = 'orden_compra' AND n.deleted_at IS NULL
);
