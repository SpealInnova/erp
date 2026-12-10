-- Solo datos (aprobado por el usuario el 2026-12-07). Completa las 3 actividades de creación del
-- proyecto que siguen abiertas en los proyectos activos, ligadas al proyecto mismo
-- (documento_tipo 'proyecto'), igual que las completa el sistema desde ahora. Su transición la
-- dejó la 074. Reintentable: solo toma las que siguen abiertas.
UPDATE proyecto_actividades a
JOIN proyectos p ON p.id = a.proyecto_id
SET a.estado = 'completada',
    a.completada_en = NOW(),
    a.documento_tipo = 'proyecto',
    a.documento_id = a.proyecto_id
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
