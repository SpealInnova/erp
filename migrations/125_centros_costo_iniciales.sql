-- Fase 7c: los 3 centros de costo genéricos con los que arranca el ERP mientras SPEAL
-- entrega los suyos; el Director Administrativo y Financiero los renombra o desactiva.
-- Solo datos; reintentable (el código es único).
INSERT IGNORE INTO centros_costo (codigo, nombre) VALUES
  ('ALM', 'Almacén'),
  ('MTO', 'Mantenimiento'),
  ('ADM', 'Administración');
