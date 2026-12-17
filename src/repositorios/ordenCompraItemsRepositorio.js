const { netoSql, subtotalSql, totalSql } = require("./valorOrdenCompra");
const { RECIBIDO_LINEA_OC_SQL, EN_CUARENTENA_SQL } = require("./recibidoOc");

// Líneas de la orden de compra. Desde la Fase 2b se actualizan por id (no se
// borran y reinsertan): conservan su enlace a la requisición y lo recibido.

const fila = (ordenCompraId, item) => [
  ordenCompraId,
  item.requisicion_item_id || null,
  item.inventario_item_id || null,
  item.no_inventariable ? 1 : 0,
  item.descripcion,
  item.cantidad,
  item.precio_unitario,
  item.descuento_pct || 0,
  item.iva_pct || 0,
];

async function insertarMuchos(pool, ordenCompraId, items) {
  if (items.length === 0) {
    return;
  }
  await pool.query(
    `INSERT INTO orden_compra_items
       (orden_compra_id, requisicion_item_id, inventario_item_id, no_inventariable, descripcion,
        cantidad, precio_unitario, descuento_pct, iva_pct)
     VALUES ?`,
    [items.map((item) => fila(ordenCompraId, item))]
  );
}

async function actualizarLinea(conexion, id, item) {
  await conexion.query(
    `UPDATE orden_compra_items
     SET requisicion_item_id = ?, inventario_item_id = ?, no_inventariable = ?, descripcion = ?,
         cantidad = ?, precio_unitario = ?, descuento_pct = ?, iva_pct = ?
     WHERE id = ?`,
    [...fila(null, item).slice(1), id]
  );
}

async function eliminarLineas(conexion, ids) {
  if (ids.length === 0) return;
  await conexion.query("DELETE FROM orden_compra_items WHERE id IN (?)", [ids]);
}

// Cada línea con su código, su unidad, su valor y lo recibido en almacén (con lo que está en
// cuarentena, que además se muestra aparte; recibidoOc.js).
async function listarPorOrden(pool, ordenCompraId) {
  const [filas] = await pool.query(
    `SELECT oci.*, ii.codigo, ii.tipo AS tipo_item, COALESCE(ii.unidad, ri.unidad) AS unidad,
            ii.requiere_inspeccion,
            (SELECT COUNT(*) FROM recepciones_oc_cuarentena q
              WHERE q.orden_compra_item_id = oci.id) AS lineas_cuarentena,
            ${netoSql("oci")} AS neto_unitario, ${subtotalSql("oci")} AS subtotal,
            ${totalSql("oci")} AS total,
            ${RECIBIDO_LINEA_OC_SQL("oci")} AS recibido,
            ${EN_CUARENTENA_SQL("oci")} AS en_cuarentena
     FROM orden_compra_items oci
     LEFT JOIN inventario_items ii ON ii.id = oci.inventario_item_id
     LEFT JOIN requisicion_items ri ON ri.id = oci.requisicion_item_id
     WHERE oci.orden_compra_id = ? ORDER BY oci.id`,
    [ordenCompraId]
  );
  return filas.map((f) => ({
    ...f,
    cantidad: Number(f.cantidad),
    precio_unitario: Number(f.precio_unitario),
    descuento_pct: Number(f.descuento_pct),
    iva_pct: Number(f.iva_pct),
    neto_unitario: Number(f.neto_unitario),
    subtotal: Number(f.subtotal),
    total: Number(f.total),
    recibido: Number(f.recibido),
    en_cuarentena: Number(f.en_cuarentena),
    lineas_cuarentena: Number(f.lineas_cuarentena),
    requiere_inspeccion: Boolean(Number(f.requiere_inspeccion)),
  }));
}

module.exports = { insertarMuchos, actualizarLinea, eliminarLineas, listarPorOrden };
