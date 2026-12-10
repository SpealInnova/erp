-- Solo datos (Fase 3a, aprobada el 2026-12-09). Hasta hoy cada expediente era de su
-- proyecto: cada expediente vigente queda como un modelo de ese proyecto, con tantos
-- equipos como tenga en el registro (mínimo 1). Así lo existente sigue igual.
-- Reintentable: no repite la línea si ya existe.
INSERT INTO proyecto_modelos (proyecto_id, expediente_id, cantidad, created_by, created_at)
SELECT e.proyecto_id, e.id,
       GREATEST(1, (SELECT COUNT(*) FROM equipos q
                     WHERE q.expediente_id = e.id AND q.deleted_at IS NULL)),
       e.created_by, e.created_at
FROM expedientes_diseno e
JOIN proyectos p ON p.id = e.proyecto_id
WHERE e.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM proyecto_modelos m
                   WHERE m.expediente_id = e.id AND m.proyecto_id = e.proyecto_id
                     AND m.deleted_at IS NULL);
