-- Solo datos (aprobado por el usuario el 2026-12-07). Las 3 actividades de creación del proyecto
-- ("Crear proyecto en el sistema", "Asignar código del proyecto" y "Registrar cliente / área
-- solicitante") ahora se marcan solas: el proyecto ya existe con su código y su cliente (ver
-- src/dominio/requisitosDeFase.js). En los proyectos activos que ya las tienen abiertas, primero
-- queda su transición a completada (para los tiempos de los procesos) y la 075 las completa.
-- Reintentable: solo toma las que siguen abiertas.
INSERT INTO transiciones_estado
  (entidad, registro_id, proyecto_id, estado_anterior, estado_nuevo, usuario_id)
SELECT 'actividad', a.id, a.proyecto_id, a.estado, 'completada', NULL
FROM proyecto_actividades a
JOIN proyectos p ON p.id = a.proyecto_id
WHERE a.deleted_at IS NULL
  AND a.origen = 'plantilla'
  AND a.fase = 'planeacion'
  AND a.estado <> 'completada'
  AND a.descripcion IN (
    'Crear proyecto en el sistema',
    'Asignar código del proyecto',
    'Registrar cliente / área solicitante'
  )
  AND p.deleted_at IS NULL
  AND p.estado NOT IN ('cerrado', 'cancelado');
