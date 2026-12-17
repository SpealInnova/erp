const { listarPaginado } = require("./consultaListado");
const { DESTINO_REQUISICION_SQL } = require("./destinoRequisicion");

// Centro de costo de la requisición (Fase 7c): las de proyecto no lo llevan.
const CENTRO_COSTO = "cc.codigo AS centro_costo_codigo, cc.nombre AS centro_costo_nombre";
const JOIN_CENTRO_COSTO = "LEFT JOIN centros_costo cc ON cc.id = r.centro_costo_id";

async function buscarPorNumero(pool, numero) {
  const [filas] = await pool.query("SELECT id FROM requisiciones WHERE numero_requisicion = ?", [
    numero,
  ]);
  return filas[0] || null;
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO requisiciones
       (numero_requisicion, proyecto_id, tipo, centro_costo_id, solicitante_id, procedencia, estado)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.numero_requisicion,
      datos.proyecto_id,
      datos.tipo,
      datos.centro_costo_id || null,
      datos.solicitante_id,
      datos.procedencia,
      datos.estado,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    `SELECT r.*, ${CENTRO_COSTO} FROM requisiciones r ${JOIN_CENTRO_COSTO}
     WHERE r.id = ? AND r.deleted_at IS NULL`,
    [id]
  );
  return filas[0] || null;
}

// Página de la lista (más recientes primero) con búsqueda por texto y estado;
// trae resueltos los nombres que la tabla muestra. Devuelve { filas, total }.
async function listar(pool, { limite, offset, q, estado }) {
  return listarPaginado(pool, {
    columnas: `r.*, p.codigo_pry AS proyecto_codigo, p.nombre_proyecto AS proyecto_nombre,
      u.nombre AS solicitante_nombre, ${CENTRO_COSTO}`,
    desde: `FROM requisiciones r
       LEFT JOIN proyectos p ON p.id = r.proyecto_id
       LEFT JOIN usuarios u ON u.id = r.solicitante_id
       ${JOIN_CENTRO_COSTO}`,
    condiciones: ["r.deleted_at IS NULL"],
    q,
    buscarEn: ["r.numero_requisicion", "p.codigo_pry", "p.nombre_proyecto", "cc.codigo", "cc.nombre"],
    filtros: { "r.estado": estado },
    orden: "r.id DESC",
    limite,
    offset,
  });
}

// Bloquea la requisición mientras se crea o edita una OC suya o se entrega:
// dos OC a la vez no pasan lo pedido (Fase 2b).
async function bloquear(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM requisiciones WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

// Líneas con código que faltan por entregar al proyecto: las de una requisición
// desde almacén, y las compradas que ya llegaron (recibido > entregado).
const ENTREGADO = `(SELECT COALESCE(SUM(m.cantidad), 0) FROM inventario_movimientos m
     WHERE m.requisicion_item_id = ri.id AND m.tipo = 'salida')`;
const RECIBIDO = `(SELECT COALESCE(SUM(m.cantidad), 0) FROM inventario_movimientos m
     JOIN orden_compra_items oci ON oci.id = m.orden_compra_item_id
     WHERE oci.requisicion_item_id = ri.id AND m.tipo = 'entrada')`;
const LINEA_POR_ENTREGAR = `ri.inventario_item_id IS NOT NULL AND ri.cantidad > ${ENTREGADO}
  AND (r.procedencia = 'almacen' OR ${RECIBIDO} > ${ENTREGADO})`;

// Requisiciones con algo por entregar (pestaña "Por entregar" de Almacén): las de proyecto,
// mantenimiento y administrativas; la reposición no se entrega (Fase 7c).
async function listarPorEntregar(pool, { limite, offset, q }) {
  return listarPaginado(pool, {
    columnas: `r.id, r.numero_requisicion, r.procedencia, r.estado, r.tipo,
      DATE_FORMAT(r.created_at, '%Y-%m-%d') AS creada, r.proyecto_id, p.codigo_pry,
      p.nombre_proyecto, ${CENTRO_COSTO}, ${DESTINO_REQUISICION_SQL} AS destino,
      u.nombre AS solicitante_nombre,
      (SELECT COUNT(*) FROM requisicion_items ri WHERE ri.requisicion_id = r.id
         AND ${LINEA_POR_ENTREGAR}) AS lineas_por_entregar`,
    desde: `FROM requisiciones r
       LEFT JOIN proyectos p ON p.id = r.proyecto_id
       LEFT JOIN usuarios u ON u.id = r.solicitante_id
       ${JOIN_CENTRO_COSTO}`,
    condiciones: [
      "r.deleted_at IS NULL",
      "r.estado <> 'cerrada'",
      "r.tipo <> 'reposicion'",
      `EXISTS (SELECT 1 FROM requisicion_items ri WHERE ri.requisicion_id = r.id
         AND ${LINEA_POR_ENTREGAR})`,
    ],
    q,
    buscarEn: ["r.numero_requisicion", "p.codigo_pry", "p.nombre_proyecto", "cc.codigo", "cc.nombre"],
    orden: "r.id",
    limite,
    offset,
  });
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return;
  }
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const valores = campos.map((campo) => datos[campo]);
  await pool.query(`UPDATE requisiciones SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function actualizarEstado(pool, id, estado) {
  await pool.query("UPDATE requisiciones SET estado = ? WHERE id = ?", [estado, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE requisiciones SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = {
  bloquear,
  listarPorEntregar,
  buscarPorNumero,
  crear,
  obtenerPorId,
  listar,
  actualizar,
  actualizarEstado,
  softDelete,
};
