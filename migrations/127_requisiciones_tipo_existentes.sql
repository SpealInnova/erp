-- Fase 7c: las requisiciones anteriores sin proyecto eran reposiciones de almacén: pasan a
-- tipo "reposicion" con el centro de costo ALM. Las de proyecto ya quedaron "proyecto" por
-- el valor por defecto de la 126. Solo datos; reintentable (no toca las que ya tienen centro).
UPDATE requisiciones
SET tipo = 'reposicion',
    centro_costo_id = (SELECT c.id FROM centros_costo c WHERE c.codigo = 'ALM')
WHERE proyecto_id IS NULL AND centro_costo_id IS NULL;
