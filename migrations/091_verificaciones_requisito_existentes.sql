-- Solo datos (Fase 3b, aprobada el 2026-12-09): liga cada verificación anterior al
-- requisito de su expediente con el mismo nombre. La comparación usa la intercalación de la
-- base, que no distingue mayúsculas ni tildes; si hay dos con el mismo nombre, el primero.
-- Lo que no coincide queda en NULL ("por revisar"). Reintentable.
UPDATE verificaciones v
SET v.requisito_id = (
  SELECT MIN(r.id) FROM requisitos_entrada r
  WHERE r.expediente_id = v.expediente_id AND r.deleted_at IS NULL
    AND TRIM(r.requisito) = TRIM(v.requisito_verificado)
)
WHERE v.requisito_id IS NULL;
