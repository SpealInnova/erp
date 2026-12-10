-- Fase 4 (aprobada el 2026-12-10): cada ítem del acta de entrega es un equipo del registro
-- (equipo_id) o un ítem no serializado (accesorio, repuesto o equipo de terceros). En los
-- ítems anteriores ambos quedan NULL hasta el relleno (098); lo que no se liga queda
-- "por revisar". Aditiva y reintentable.
ALTER TABLE acta_entrega_items
  ADD COLUMN IF NOT EXISTS equipo_id INT UNSIGNED NULL AFTER numero_serie,
  ADD COLUMN IF NOT EXISTS no_serializado TINYINT(1) NULL AFTER equipo_id,
  ADD KEY IF NOT EXISTS idx_acta_entrega_items_equipo (equipo_id),
  ADD CONSTRAINT fk_acta_entrega_items_equipo FOREIGN KEY IF NOT EXISTS (equipo_id)
    REFERENCES equipos(id);
