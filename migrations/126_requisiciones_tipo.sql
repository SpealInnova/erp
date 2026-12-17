-- Fase 7c (fila 5.2): el tipo de la requisición y su centro de costo. Una de proyecto lleva
-- el proyecto (que hace de centro de costo); reposición, mantenimiento y administrativa no
-- llevan proyecto y exigen centro de costo (dominio/tiposRequisicion.js). Aditiva y
-- reintentable; la 127 pone el tipo de las anteriores.
ALTER TABLE requisiciones
  ADD COLUMN IF NOT EXISTS tipo ENUM('proyecto', 'reposicion', 'mantenimiento', 'administrativa')
    NOT NULL DEFAULT 'proyecto' AFTER proyecto_id,
  ADD COLUMN IF NOT EXISTS centro_costo_id INT UNSIGNED NULL AFTER tipo,
  ADD CONSTRAINT fk_requisiciones_centro_costo FOREIGN KEY IF NOT EXISTS (centro_costo_id)
    REFERENCES centros_costo(id);
