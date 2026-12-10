-- Solo datos (Fase 4, aprobada el 2026-12-10): el acta de cierre sin acta de entrega toma la
-- de su proyecto cuando este tiene una sola. Si tiene varias o ninguna queda "por revisar"
-- (D10.c). Reintentable.
UPDATE actas_cierre_satisfaccion c
JOIN (
  SELECT proyecto_id, MIN(id) AS acta_id
  FROM actas_entrega_equipos
  WHERE deleted_at IS NULL
  GROUP BY proyecto_id
  HAVING COUNT(*) = 1
) e ON e.proyecto_id = c.proyecto_id
SET c.acta_entrega_id = e.acta_id
WHERE c.acta_entrega_id IS NULL;
