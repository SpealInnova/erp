-- Solo datos (Fase 3a, aprobada el 2026-12-09). Hasta hoy la FAT era la validación
-- conforme del expediente. En los proyectos que ya pasaron Calidad/FAT, cada equipo
-- de un expediente con validación conforme recibe una FAT conforme tomada de ella,
-- para que el paso a Logística y sus actividades sigan cumplidos. Reintentable: no
-- toca los equipos que ya tienen FAT.
INSERT INTO pruebas_fat (equipo_id, fecha, resultado, responsable_id, observaciones, created_at)
SELECT q.id, DATE(MIN(v.created_at)), 'conforme', e.responsable_diseno_id,
       CONCAT('Tomada de la validación del expediente ', e.codigo_expediente,
              ' al pasar a la FAT por equipo (migración 083).'),
       MIN(v.created_at)
FROM equipos q
JOIN expedientes_diseno e ON e.id = q.expediente_id AND e.deleted_at IS NULL
JOIN proyectos p ON p.id = q.proyecto_id AND p.deleted_at IS NULL
JOIN validaciones v ON v.expediente_id = e.id AND v.deleted_at IS NULL
WHERE q.deleted_at IS NULL
  AND q.origen = 'expediente'
  AND LOWER(TRIM(v.resultado)) IN ('conforme', 'si', 'sí', 'ok', 'cumple')
  AND p.estado IN ('logistica', 'instalacion', 'sat', 'seguimiento', 'cerrado')
  AND NOT EXISTS (SELECT 1 FROM pruebas_fat f WHERE f.equipo_id = q.id AND f.deleted_at IS NULL)
GROUP BY q.id, e.responsable_diseno_id, e.codigo_expediente;
