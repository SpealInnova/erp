const { listarPaginado } = require("./consultaListado");

// Líneas recibidas en cuarentena (Fase 7c, recepciones_oc_cuarentena): lo que llegó de un ítem
// que requiere inspección y espera, o ya tuvo, la decisión de Calidad (dominio/cuarentena.js).

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO recepciones_oc_cuarentena
       (recepcion_id, orden_compra_item_id, inventario_item_id, cantidad, costo_unitario, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      datos.recepcion_id,
      datos.orden_compra_item_id,
      datos.inventario_item_id,
      datos.cantidad,
      datos.costo_unitario,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

// Lo que se muestra de cada línea: el ítem, la OC, el proveedor, la recepción y quién recibió
// y decidió.
const COLUMNAS = `q.*, i.codigo, i.descripcion, i.unidad, i.tipo AS tipo_item,
  oc.id AS orden_compra_id, oc.numero_oc, oc.created_by AS orden_creada_por,
  pr.razon_social AS proveedor, DATE_FORMAT(rc.fecha, '%Y-%m-%d') AS fecha_recepcion,
  rc.documento_proveedor, ur.nombre AS recibido_por, ud.nombre AS decidido_por_nombre`;
const DESDE = `FROM recepciones_oc_cuarentena q
  JOIN inventario_items i ON i.id = q.inventario_item_id
  JOIN orden_compra_items oci ON oci.id = q.orden_compra_item_id
  JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id
  JOIN proveedores pr ON pr.id = oc.proveedor_id
  JOIN recepciones_oc rc ON rc.id = q.recepcion_id
  LEFT JOIN usuarios ur ON ur.id = q.created_by
  LEFT JOIN usuarios ud ON ud.id = q.decidido_por`;

const aNumeros = (f) => ({
  ...f,
  cantidad: Number(f.cantidad),
  costo_unitario: Number(f.costo_unitario),
  cantidad_aceptada: f.cantidad_aceptada === null ? null : Number(f.cantidad_aceptada),
  cantidad_rechazada: f.cantidad_rechazada === null ? null : Number(f.cantidad_rechazada),
});

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(`SELECT ${COLUMNAS} ${DESDE} WHERE q.id = ?`, [id]);
  return filas[0] ? aNumeros(filas[0]) : null;
}

// Bloquea solo la línea mientras Calidad decide: dos decisiones a la vez no entran dos veces.
async function bloquear(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM recepciones_oc_cuarentena WHERE id = ? FOR UPDATE",
    [id]
  );
  return filas[0] ? aNumeros(filas[0]) : null;
}

// Filtros de la lista: por decidir (lo de siempre), con algo rechazado (por devolver al
// proveedor) o ya decididas.
const CONDICION_ESTADO = {
  pendiente: "q.decidido_en IS NULL",
  rechazada: "q.cantidad_rechazada > 0",
  decidida: "q.decidido_en IS NOT NULL",
};

async function listar(pool, { estado = "pendiente", itemId, limite, offset, q }) {
  return listarPaginado(pool, {
    columnas: COLUMNAS,
    desde: DESDE,
    condiciones: [CONDICION_ESTADO[estado] || CONDICION_ESTADO.pendiente],
    q,
    buscarEn: ["i.codigo", "i.descripcion", "oc.numero_oc", "pr.razon_social"],
    filtros: { "q.inventario_item_id": itemId },
    orden: estado === "pendiente" ? "q.created_at, q.id" : "q.decidido_en DESC, q.id DESC",
    limite,
    offset,
  }).then(({ filas, total }) => ({ filas: filas.map(aNumeros), total }));
}

// Lo que hay por decidir, en total, para el menú y el tablero de almacén.
async function contarPendientes(pool) {
  const [filas] = await pool.query(
    "SELECT COUNT(*) AS total FROM recepciones_oc_cuarentena WHERE decidido_en IS NULL"
  );
  return Number(filas[0].total);
}

// Guarda la decisión solo si sigue sin decidir; devuelve cuántas filas cambió.
async function decidir(conexion, id, datos) {
  const [resultado] = await conexion.query(
    `UPDATE recepciones_oc_cuarentena
     SET cantidad_aceptada = ?, cantidad_rechazada = ?, motivo_rechazo = ?, observaciones = ?,
         decidido_por = ?, decidido_en = ?, movimiento_id = ?
     WHERE id = ? AND decidido_en IS NULL`,
    [
      datos.cantidad_aceptada,
      datos.cantidad_rechazada,
      datos.motivo_rechazo,
      datos.observaciones,
      datos.decidido_por,
      datos.decidido_en,
      datos.movimiento_id || null,
      id,
    ]
  );
  return resultado.affectedRows;
}

// Las líneas en cuarentena de unas recepciones (para el detalle de la OC).
async function listarPorRecepciones(pool, recepcionIds) {
  if (recepcionIds.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE q.recepcion_id IN (?) ORDER BY q.id`,
    [recepcionIds]
  );
  return filas.map(aNumeros);
}

module.exports = {
  crear,
  obtenerPorId,
  bloquear,
  listar,
  contarPendientes,
  decidir,
  listarPorRecepciones,
};
