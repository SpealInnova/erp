const { listarPaginado } = require("./consultaListado");
const { HOY_COLOMBIA_SQL: HOY } = require("../dominio/fechaColombia");

// Kardex del almacén: solo se insertan filas (y se suma lo devuelto a un préstamo).

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO inventario_movimientos
       (item_id, tipo, fecha, cantidad, costo_unitario, saldo, costo_promedio, proyecto_id,
        centro_costo_id, entregado_a_id, entregado_a, prestamo_id, recepcion_id,
        orden_compra_item_id, requisicion_item_id, devolucion_prevista, observaciones, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.item_id,
      datos.tipo,
      datos.fecha,
      datos.cantidad,
      datos.costo_unitario,
      datos.saldo,
      datos.costo_promedio,
      datos.proyecto_id || null,
      datos.centro_costo_id || null,
      datos.entregado_a_id || null,
      datos.entregado_a || null,
      datos.prestamo_id || null,
      datos.recepcion_id || null,
      datos.orden_compra_item_id || null,
      datos.requisicion_item_id || null,
      datos.devolucion_prevista || null,
      datos.observaciones || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

// Lo que se muestra de cada movimiento: el ítem, el proyecto o el centro de costo (7c), a
// quién y quién lo registró.
const COLUMNAS = `m.*, i.codigo, i.descripcion, i.marca, i.unidad, i.tipo AS tipo_item,
  p.codigo_pry, p.nombre_proyecto, cc.codigo AS centro_costo_codigo,
  cc.nombre AS centro_costo_nombre, COALESCE(ue.nombre, m.entregado_a) AS persona,
  uc.nombre AS registrado_por`;
const DESDE = `FROM inventario_movimientos m
  JOIN inventario_items i ON i.id = m.item_id
  LEFT JOIN proyectos p ON p.id = m.proyecto_id
  LEFT JOIN centros_costo cc ON cc.id = m.centro_costo_id
  LEFT JOIN usuarios ue ON ue.id = m.entregado_a_id
  LEFT JOIN usuarios uc ON uc.id = m.created_by`;

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(`SELECT ${COLUMNAS} ${DESDE} WHERE m.id = ?`, [id]);
  return filas[0] || null;
}

// Bloquea el préstamo mientras se registra su devolución.
async function obtenerPrestamoParaDevolucion(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM inventario_movimientos WHERE id = ? AND tipo = 'prestamo' FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

async function sumarDevuelto(conexion, prestamoId, cantidad) {
  await conexion.query("UPDATE inventario_movimientos SET devuelto = devuelto + ? WHERE id = ?", [
    cantidad,
    prestamoId,
  ]);
}

async function listar(pool, { limite, offset, q, itemId, proyectoId, tipo, desde, hasta }) {
  const condiciones = [];
  const parametros = [];
  if (desde) {
    condiciones.push("m.fecha >= ?");
    parametros.push(desde);
  }
  if (hasta) {
    condiciones.push("m.fecha <= ?");
    parametros.push(hasta);
  }
  return listarPaginado(pool, {
    columnas: COLUMNAS,
    desde: DESDE,
    condiciones,
    parametros,
    q,
    buscarEn: ["i.codigo", "i.descripcion"],
    filtros: { "m.item_id": itemId, "m.proyecto_id": proyectoId, "m.tipo": tipo },
    orden: "m.id DESC",
    limite,
    offset,
  });
}

// Préstamos con algo por devolver; los vencidos primero.
const PENDIENTE = "(m.cantidad - m.devuelto)";
const VENCIDO = `(m.devolucion_prevista IS NOT NULL AND m.devolucion_prevista < ${HOY})`;

async function listarPrestamosAbiertos(pool, { limite, offset, q, soloVencidos }) {
  const condiciones = ["m.tipo = 'prestamo'", `${PENDIENTE} > 0`];
  if (soloVencidos) condiciones.push(VENCIDO);
  return listarPaginado(pool, {
    columnas: `${COLUMNAS}, ${PENDIENTE} AS pendiente, ${VENCIDO} AS vencido`,
    desde: DESDE,
    condiciones,
    q,
    buscarEn: ["i.codigo", "i.descripcion", "ue.nombre", "m.entregado_a"],
    orden: `${VENCIDO} DESC, m.devolucion_prevista IS NULL, m.devolucion_prevista, m.id`,
    limite,
    offset,
  });
}

module.exports = {
  crear,
  obtenerPorId,
  obtenerPrestamoParaDevolucion,
  sumarDevuelto,
  listar,
  listarPrestamosAbiertos,
};
