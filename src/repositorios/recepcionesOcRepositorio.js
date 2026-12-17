const { estadoLinea, TEXTO_ESTADO } = require("../dominio/cuarentena");

// Recepciones en almacén de lo comprado en una OC (Fase 2b). Cada línea recibida
// es una entrada del kardex con recepcion_id y orden_compra_item_id. Desde la Fase 7c, la
// de un ítem con inspección es una línea en cuarentena (recepciones_oc_cuarentena); lo que
// Calidad acepta entra al kardex con la misma recepción y se muestra en la línea de
// cuarentena, no como otra línea.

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

// Recepciones de una OC con sus líneas: lo que entró al kardex al recibir y lo que quedó en
// cuarentena (con su estado).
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
     WHERE m.recepcion_id IN (?)
       AND NOT EXISTS (SELECT 1 FROM recepciones_oc_cuarentena q WHERE q.movimiento_id = m.id)
     ORDER BY m.id`,
    [recepciones.map((r) => r.id)]
  );
  const [enCuarentena] = await pool.query(
    `SELECT q.id AS cuarentena_id, q.recepcion_id, q.orden_compra_item_id, q.cantidad,
            q.costo_unitario, q.cantidad_aceptada, q.cantidad_rechazada, q.motivo_rechazo,
            q.decidido_en, q.movimiento_id, i.id AS item_id, i.codigo, i.descripcion, i.unidad
     FROM recepciones_oc_cuarentena q JOIN inventario_items i ON i.id = q.inventario_item_id
     WHERE q.recepcion_id IN (?) ORDER BY q.id`,
    [recepciones.map((r) => r.id)]
  );
  const todas = [
    ...lineas.map((l) => ({ ...l, cuarentena: null })),
    ...enCuarentena.map((l) => {
      const estado = estadoLinea(l);
      return {
        recepcion_id: l.recepcion_id,
        orden_compra_item_id: l.orden_compra_item_id,
        movimiento_id: l.movimiento_id,
        cantidad: l.cantidad,
        costo_unitario: l.costo_unitario,
        item_id: l.item_id,
        codigo: l.codigo,
        descripcion: l.descripcion,
        unidad: l.unidad,
        cuarentena: {
          id: l.cuarentena_id,
          estado,
          texto: TEXTO_ESTADO[estado],
          cantidad_aceptada: l.cantidad_aceptada === null ? null : Number(l.cantidad_aceptada),
          cantidad_rechazada: l.cantidad_rechazada === null ? null : Number(l.cantidad_rechazada),
          motivo_rechazo: l.motivo_rechazo,
        },
      };
    }),
  ];
  return recepciones.map((r) => ({
    ...r,
    lineas: todas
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
