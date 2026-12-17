-- Fase 7c (inspección al recibir, fila 5.6): lo que se recibe de un ítem que la requiere
-- queda en cuarentena hasta que Calidad lo acepte o lo rechace. Arranca apagado en todos
-- los ítems hasta que SPEAL diga cuáles la requieren. Aditiva y reintentable.
ALTER TABLE inventario_items
  ADD COLUMN IF NOT EXISTS requiere_inspeccion TINYINT(1) NOT NULL DEFAULT 0 AFTER stock_minimo;
