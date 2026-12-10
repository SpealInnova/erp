-- Solo datos (Fase 4, aprobada el 2026-12-10): el presupuesto vacío de un proyecto con
-- cotizaciones aceptadas se llena con su suma antes de IVA (la regla de
-- src/dominio/comercialEntrega.js). Un presupuesto cargado que no cuadra no se toca: queda
-- "por revisar" (D1.d). Reintentable.
UPDATE proyectos p
JOIN (
  SELECT c.proyecto_id,
    SUM(i.cantidad * i.valor_unitario * (1 - i.descuento_porcentaje / 100)) AS subtotal
  FROM cotizaciones c
  JOIN cotizacion_items i ON i.cotizacion_id = c.id
  WHERE c.deleted_at IS NULL AND c.estado = 'aceptada' AND c.proyecto_id IS NOT NULL
  GROUP BY c.proyecto_id
) s ON s.proyecto_id = p.id
SET p.presupuesto_estimado = ROUND(s.subtotal, 2)
WHERE p.deleted_at IS NULL
  AND (p.presupuesto_estimado IS NULL OR p.presupuesto_estimado = 0);
