const { subtotalSql } = require("./valorOrdenCompra");
const { ESTADOS_APROBADA, ESTADOS_PAGADA } = require("../dominio/valorOrdenCompra");

/* Costo de un proyecto, antes de IVA (Fase 2b). Una sola regla para la ficha,
   la lista de proyectos, los tableros y el auditor de desconexiones:
   - comprometido: líneas de OC aprobadas (las pendientes de aprobar no cuentan, D5.a);
   - pagado: líneas de OC pagadas o contabilizadas;
   - consumido de almacén: salidas al proyecto menos lo que devolvió, al costo
     de cada movimiento (las entradas de una recepción no llevan proyecto);
   - compras directas: líneas aprobadas sin código (servicios, cargos adicionales
     y las OC anteriores a la 2b), que no pasan por el almacén;
   - costo real = consumido de almacén + compras directas.
   "proyecto" es texto fijo del código ("?" o "p.id"), nunca un dato del usuario. */

function columna(proyecto) {
  if (!["?", "p.id"].includes(proyecto)) throw new Error(`Proyecto no válido: ${proyecto}`);
  return proyecto;
}

// Estados del código (constantes del dominio), no datos del usuario.
const enLista = (estados) => estados.map((e) => `'${e}'`).join(", ");

const deSusOc = (proyecto) => `FROM orden_compra_items oci
     JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id AND oc.deleted_at IS NULL
     JOIN requisiciones r ON r.id = oc.requisicion_id AND r.deleted_at IS NULL
     WHERE r.proyecto_id = ${columna(proyecto)}`;

const comprometidoDe = (proyecto) =>
  `SELECT COALESCE(SUM(${subtotalSql("oci")}), 0) ${deSusOc(proyecto)}
     AND oc.estado IN (${enLista(ESTADOS_APROBADA)})`;

const pagadoDe = (proyecto) =>
  `SELECT COALESCE(SUM(${subtotalSql("oci")}), 0) ${deSusOc(proyecto)}
     AND oc.estado IN (${enLista(ESTADOS_PAGADA)})`;

const directasDe = (proyecto) =>
  `SELECT COALESCE(SUM(${subtotalSql("oci")}), 0) ${deSusOc(proyecto)}
     AND oc.estado IN (${enLista(ESTADOS_APROBADA)}) AND oci.inventario_item_id IS NULL`;

const consumidoDe = (proyecto) =>
  `SELECT COALESCE(SUM(CASE m.tipo
        WHEN 'salida' THEN m.cantidad * m.costo_unitario
        WHEN 'entrada' THEN -m.cantidad * m.costo_unitario
        ELSE 0 END), 0)
     FROM inventario_movimientos m WHERE m.proyecto_id = ${columna(proyecto)}`;

const costoRealDe = (proyecto) => `((${consumidoDe(proyecto)}) + (${directasDe(proyecto)}))`;

const redondear = (valor) => Math.round(Number(valor) * 100) / 100;

// { comprometido, pagado, consumido_almacen, compras_directas, costo_real } de un proyecto.
async function obtenerCosto(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT (${comprometidoDe("?")}) AS comprometido, (${pagadoDe("?")}) AS pagado,
            (${consumidoDe("?")}) AS consumido_almacen, (${directasDe("?")}) AS compras_directas`,
    [proyectoId, proyectoId, proyectoId, proyectoId]
  );
  const f = filas[0];
  const costo = {
    comprometido: redondear(f.comprometido),
    pagado: redondear(f.pagado),
    consumido_almacen: redondear(f.consumido_almacen),
    compras_directas: redondear(f.compras_directas),
  };
  return { ...costo, costo_real: redondear(costo.consumido_almacen + costo.compras_directas) };
}

module.exports = {
  comprometidoDe,
  pagadoDe,
  directasDe,
  consumidoDe,
  costoRealDe,
  obtenerCosto,
  enLista,
};
