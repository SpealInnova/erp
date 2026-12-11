-- Fase 6d (datos del FO-ID-001), aprobada por el usuario el 2026-12-10.
-- Relación de cada salida con la entrada de diseño (FO-ID-001, Salidas). Opcional: es un
-- vínculo descriptivo y no bloquea la liberación. Aditiva y reintentable.
ALTER TABLE salidas_diseno
  ADD COLUMN IF NOT EXISTS relacion_entrada VARCHAR(255) NULL AFTER fecha;
