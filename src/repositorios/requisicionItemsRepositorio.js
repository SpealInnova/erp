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
    item.bom_item_id ? item.version_diseno || null : null,
    item.descripcion,
    item.cantidad,
    item.unidad,
    item.motivo_fuera_bom || null,
  ]);
  await pool.query(
    `INSERT INTO requisicion_items
       (requisicion_id, inventario_item_id, no_inventariable, bom_item_id, version_diseno,
        descripcion, cantidad, unidad, motivo_fuera_bom)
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
// Lo que llegó y espera la decisión de Calidad (Fase 7c): no está en el kardex ni se entrega.
const EN_CUARENTENA = `(SELECT COALESCE(SUM(q.cantidad), 0) FROM recepciones_oc_cuarentena q
     JOIN orden_compra_items oci ON oci.id = q.orden_compra_item_id
     WHERE oci.requisicion_item_id = ri.id AND q.decidido_en IS NULL)`;

// bom_expediente: el expediente de la línea de la BOM de donde viene (Fase 2c);
// version_vigente: la versión de su diseño hoy (Fase 3b; ri.version_diseno es con la que se pidió).
const COLUMNAS = `ri.*, ii.codigo, ii.tipo AS tipo_item, ii.cantidad AS en_almacen,
  ii.deleted_at AS item_eliminado, ${COMPRADO} AS comprado, ${RECIBIDO} AS recibido,
  ${ENTREGADO} AS entregado, ${EN_CUARENTENA} AS en_cuarentena, be.codigo_expediente AS bom_expediente,
  be.codigo_diseno AS bom_codigo_diseno, be.modelo AS bom_modelo,
  be.version_diseno AS version_vigente`;

const aNumeros = (f) => ({
  ...f,
  cantidad: Number(f.cantidad),
  en_almacen: f.en_almacen === null ? null : Number(f.en_almacen),
  comprado: Number(f.comprado),
  recibido: Number(f.recibido),
  entregado: Number(f.entregado),
  en_cuarentena: Number(f.en_cuarentena),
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

// Líneas pedidas de la BOM de un expediente, con la versión del diseño con la que se pidieron
// (Fase 3b: "Quedaron con la versión anterior" de cada cambio aprobado).
async function listarDeBomExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT ri.id, ri.requisicion_id, ri.version_diseno, r.numero_requisicion, r.proyecto_id,
            p.codigo_pry
     FROM requisicion_items ri
     JOIN bom_items b ON b.id = ri.bom_item_id
     JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
     LEFT JOIN proyectos p ON p.id = r.proyecto_id
     WHERE b.expediente_id = ?
     ORDER BY r.id, ri.id`,
    [expedienteId]
  );
  return filas;
}

async function eliminarPorRequisicion(pool, requisicionId) {
  await pool.query("DELETE FROM requisicion_items WHERE requisicion_id = ?", [requisicionId]);
}

module.exports = {
  insertarMuchos,
  listarPorRequisicion,
  contarEnlaces,
  fijarCodigo,
  listarDeBomExpediente,
  eliminarPorRequisicion,
};
