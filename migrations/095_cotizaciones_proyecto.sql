-- Fase 4 (aprobada por el usuario el 2026-12-10): cada cotización es de un solo proyecto y un
-- proyecto puede tener varias (la de origen y las adicionales). proyectos.cotizacion_id se
-- queda: marca la cotización "origen". Aditiva y reintentable.
ALTER TABLE cotizaciones
  ADD COLUMN IF NOT EXISTS proyecto_id INT UNSIGNED NULL AFTER cliente_id,
  ADD KEY IF NOT EXISTS idx_cotizaciones_proyecto (proyecto_id),
  ADD CONSTRAINT fk_cotizaciones_proyecto FOREIGN KEY IF NOT EXISTS (proyecto_id)
    REFERENCES proyectos(id);
