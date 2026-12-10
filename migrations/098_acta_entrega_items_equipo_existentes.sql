-- Solo datos (Fase 4, aprobada el 2026-12-10): liga cada ítem anterior al equipo del registro
-- con su serial, si el equipo es del mismo cliente del acta. Los ítems sin serial y los de un
-- serial que no está en el registro quedan "por revisar" (D10.a y D10.b). Reintentable.
UPDATE acta_entrega_items ai
JOIN actas_entrega_equipos a ON a.id = ai.acta_id
JOIN equipos q ON q.numero_serie = ai.numero_serie AND q.deleted_at IS NULL
  AND q.cliente_id = a.cliente_id
SET ai.equipo_id = q.id, ai.no_serializado = 0
WHERE ai.equipo_id IS NULL AND ai.no_serializado IS NULL
  AND ai.numero_serie IS NOT NULL AND TRIM(ai.numero_serie) <> '';
