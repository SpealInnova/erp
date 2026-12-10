-- Solo datos (Fase 3a, aprobada el 2026-12-09). El serial deja de escribirse en el
-- expediente: el que aún no esté en el registro de equipos entra con su proyecto,
-- como en la 041. Reintentable.
INSERT INTO equipos
  (numero_serie, cliente_id, proyecto_id, expediente_id, descripcion, modelo, origen,
   created_by, created_at)
SELECT e.numero_serie, p.cliente_id, e.proyecto_id, e.id, e.producto_nombre, e.modelo,
       'expediente', e.created_by, e.created_at
FROM expedientes_diseno e
JOIN proyectos p ON p.id = e.proyecto_id
WHERE e.deleted_at IS NULL AND e.numero_serie IS NOT NULL AND e.numero_serie <> ''
  AND NOT EXISTS (SELECT 1 FROM equipos q WHERE q.numero_serie = e.numero_serie);
