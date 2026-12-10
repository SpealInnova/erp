-- Requisición sin proyecto = reposición de almacén (la que propone el stock
-- mínimo, Fase 2a). Aprobada por el usuario el 2026-12-04. Reintentable.
ALTER TABLE requisiciones MODIFY COLUMN proyecto_id INT UNSIGNED NULL;
