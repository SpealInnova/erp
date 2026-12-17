// Fase 7c: lo que se muestra como destino de una requisición (alias r) o de su OC: el código
// del proyecto o, si no es de proyecto, su tipo (dominio/tiposRequisicion.js).
const DESTINO_REQUISICION_SQL = `COALESCE(p.codigo_pry, CASE r.tipo
    WHEN 'mantenimiento' THEN 'Mantenimiento'
    WHEN 'administrativa' THEN 'Administrativa'
    ELSE 'Reposición almacén' END)`;

module.exports = { DESTINO_REQUISICION_SQL };
