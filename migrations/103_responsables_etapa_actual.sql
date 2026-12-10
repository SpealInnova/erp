-- Solo datos (Fase 5, aprobada el 2026-12-10): la fase en la que está cada proyecto activo
-- tiene quién responda. Si no tiene responsable de etapa, queda el responsable del proyecto,
-- si está activo (src/dominio/personasProyecto.js). Un responsable inactivo queda "por
-- revisar" (D14.a del auditor). Reintentable: la clave única evita duplicados y reactiva una
-- asignación quitada.
INSERT INTO proyecto_fase_responsables (proyecto_id, fase, usuario_id)
SELECT p.id, p.estado, p.responsable_id
FROM proyectos p
JOIN usuarios u ON u.id = p.responsable_id AND u.activo = 1 AND u.deleted_at IS NULL
WHERE p.deleted_at IS NULL
  AND p.estado NOT IN ('cerrado', 'cancelado')
  AND NOT EXISTS (
    SELECT 1 FROM proyecto_fase_responsables f
    WHERE f.proyecto_id = p.id AND f.fase = p.estado AND f.deleted_at IS NULL
  )
ON DUPLICATE KEY UPDATE deleted_at = NULL;
