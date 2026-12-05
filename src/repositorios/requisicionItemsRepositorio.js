// Líneas de requisición. Desde la Fase 2b llevan el código del inventario (o la
// marca de servicio) y sus saldos: lo comprado en OC, lo recibido en almacén y
// lo entregado al proyecto (src/dominio/lineasCompra.js).

async function insertarMuchos(pool, requisicionId, items) {
  if (items.length === 0) {
    return;
  }
  const valores = items.map((item) => [
    requisicionId,
    item.inventario_item_id || null,
    item.no_inventariable ? 1 : 0,
    item.bom_item_id || null,
    item.descripcion,
    item.cantidad,
    item.unidad,
    item.motivo_fuera_bom || null,
  ]);
  await pool.query(
    `INSERT INTO requisicion_items
       (requisicion_id, inventario_item_id, no_inventariable, bom_item_id, descripcion, cantidad,
        unidad, motivo_fuera_bom)
     VALUES ?`,
    [valores]
  );
}

// Lo comprado de una línea: sus líneas de OC no eliminadas (en cualquier estado).
// "excluir" deja fuera una OC (la que se está editando).
const COMPRADO = `(SELECT COALESCE(SUM(oci.cantidad), 0) FROM orden_compra_items oci
     JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id AND oc.deleted_at IS NULL
     WHERE oci.requisicion_item_id = ri.id AND oc.id <> ?)`;
const RECIBIDO = `(SELECT COALESCE(SUM(m.cantidad), 0) FROM inventario_movimientos m
     JOIN orden_compra_items oci ON oci.id = m.orden_compra_item_id
     WHERE oci.requisicion_item_id = ri.id AND m.tipo = 'entrada')`;
const ENTREGADO = `(SELECT COALESCE(SUM(m.cantidad), 0) FROM inventario_movimientos m
     WHERE m.requisicion_item_id = ri.id AND m.tipo = 'salida')`;

// bom_expediente: el expediente de la línea de la BOM de donde viene (Fase 2c).
const COLUMNAS = `ri.*, ii.codigo, ii.tipo AS tipo_item, ii.cantidad AS en_almacen,
  ii.deleted_at AS item_eliminado, ${COMPRADO} AS comprado, ${RECIBIDO} AS recibido,
  ${ENTREGADO} AS entregado, be.codigo_expediente AS bom_expediente`;

const aNumeros = (f) => ({
  ...f,
  cantidad: Number(f.cantidad),
  en_almacen: f.en_almacen === null ? null : Number(f.en_almacen),
  comprado: Number(f.comprado),
  recibido: Number(f.recibido),
  entregado: Number(f.entregado),
});

async function listarPorRequisicion(pool, requisicionId, { excluirOrdenId = 0 } = {}) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} FROM requisicion_items ri
     LEFT JOIN inventario_items ii ON ii.id = ri.inventario_item_id
     LEFT JOIN bom_items b ON b.id = ri.bom_item_id
     LEFT JOIN expedientes_diseno be ON be.id = b.expediente_id
     WHERE ri.requisicion_id = ? ORDER BY ri.id`,
    [excluirOrdenId, requisicionId]
  );
  return filas.map(aNumeros);
}

// Cuántas OC (no eliminadas) y cuántas entregas tiene la requisición.
async function contarEnlaces(pool, requisicionId) {
  const [filas] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM ordenes_compra oc
         WHERE oc.requisicion_id = ? AND oc.deleted_at IS NULL) AS ordenes,
       (SELECT COUNT(*) FROM inventario_movimientos m
          JOIN requisicion_items ri ON ri.id = m.requisicion_item_id
         WHERE ri.requisicion_id = ?) AS entregas`,
    [requisicionId, requisicionId]
  );
  return { ordenes: Number(filas[0].ordenes), entregas: Number(filas[0].entregas) };
}

// La OC le pone el código a una línea de "material nuevo".
async function fijarCodigo(conexion, id, inventarioItemId) {
  await conexion.query(
    "UPDATE requisicion_items SET inventario_item_id = ? WHERE id = ? AND inventario_item_id IS NULL",
    [inventarioItemId, id]
  );
}

async function eliminarPorRequisicion(pool, requisicionId) {
  await pool.query("DELETE FROM requisicion_items WHERE requisicion_id = ?", [requisicionId]);
}

module.exports = {
  insertarMuchos,
  listarPorRequisicion,
  contarEnlaces,
  fijarCodigo,
  eliminarPorRequisicion,
};
