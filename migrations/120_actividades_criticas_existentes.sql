-- Solo datos (Fase 7a, aprobada por el usuario el 2026-12-15). Marca como críticas las
-- actividades de plantilla de la lista inicial (dominio/actividadesCriticas.js) que siguen
-- abiertas en los proyectos activos. Las ya completadas no se tocan: no se les pide aprobación.
-- Reintentable: solo toma las que siguen sin marcar.
UPDATE proyecto_actividades a
JOIN proyectos p ON p.id = a.proyecto_id
SET a.es_critica = 1
WHERE a.deleted_at IS NULL
  AND a.origen = 'plantilla'
  AND a.es_critica = 0
  AND a.estado <> 'completada'
  AND (a.fase, a.descripcion) IN (
    ('planeacion', 'Validar información inicial del proyecto'),
    ('planeacion', 'Definir entregables del proyecto'),
    ('diseno', 'Aprobar diseño final'),
    ('diseno', 'Liberar información para producción'),
    ('compras', 'Inspeccionar materiales recibidos'),
    ('compras', 'Reportar material no conforme'),
    ('produccion', 'Entregar equipo a control de calidad'),
    ('calidad_fat', 'Realizar prueba de presión'),
    ('calidad_fat', 'Realizar prueba de caudal'),
    ('calidad_fat', 'Realizar prueba de pureza'),
    ('calidad_fat', 'Liberar equipo para despacho'),
    ('logistica', 'Tomar evidencia antes del despacho'),
    ('sat', 'Firmar acta de puesta en marcha'),
    ('sat', 'Cargar evidencias SAT'),
    ('sat', 'Liberar equipo en operación')
  )
  AND p.deleted_at IS NULL
  AND p.estado NOT IN ('cerrado', 'cancelado');
