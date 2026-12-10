-- Fase 6a (gestión de riesgos), aprobada por el usuario el 2026-12-10.
-- Cómo se verificó que el control funciona y si el riesgo que queda es aceptable
-- (FO-ID-001, Riesgos; FO-ID-010, riesgo residual individual). Los riesgos que ya
-- existen quedan sin dato. Aditiva y reintentable.
ALTER TABLE riesgos_diseno
  ADD COLUMN IF NOT EXISTS verificacion_control VARCHAR(255) NULL AFTER control,
  ADD COLUMN IF NOT EXISTS aceptable ENUM('si', 'no') NULL AFTER verificacion_control;
