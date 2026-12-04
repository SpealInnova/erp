// Recepciones en almacén de lo comprado en una OC (Fase 2b). Cada línea recibida
// es una entrada del kardex con recepcion_id y orden_compra_item_id.

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO recepciones_oc (orden_compra_id, fecha, documento_proveedor, observaciones, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [
      datos.orden_compra_id,
      datos.fecha,
      datos.documento_proveedor || null,
      datos.observaciones || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

// Recepciones de una OC con sus líneas (lo que entró al kardex).
async function listarPorOrden(pool, ordenCompraId) {
  const [recepciones] = await pool.query(
    `SELECT r.id, r.orden_compra_id, DATE_FORMAT(r.fecha, '%Y-%m-%d') AS fecha,
            r.documento_proveedor, r.observaciones, r.created_at, u.nombre AS registrado_por
     FROM recepciones_oc r LEFT JOIN usuarios u ON u.id = r.created_by
     WHERE r.orden_compra_id = ? ORDER BY r.id`,
    [ordenCompraId]
  );
  if (recepciones.length === 0) return [];
  const [lineas] = await pool.query(
    `SELECT m.id AS movimiento_id, m.recepcion_id, m.orden_compra_item_id, m.cantidad,
            m.costo_unitario, i.id AS item_id, i.codigo, i.descripcion, i.unidad
     FROM inventario_movimientos m JOIN inventario_items i ON i.id = m.item_id
     WHERE m.recepcion_id IN (?) ORDER BY m.id`,
    [recepciones.map((r) => r.id)]
  );
  return recepciones.map((r) => ({
    ...r,
    lineas: lineas
      .filter((l) => l.recepcion_id === r.id)
      .map((l) => ({
        ...l,
        cantidad: Number(l.cantidad),
        costo_unitario: Number(l.costo_unitario),
      })),
  }));
}

async function contarPorOrden(pool, ordenCompraId) {
  const [filas] = await pool.query(
    "SELECT COUNT(*) AS total FROM recepciones_oc WHERE orden_compra_id = ?",
    [ordenCompraId]
  );
  return Number(filas[0].total);
}

module.exports = { crear, listarPorOrden, contarPorOrden };
