const { listarPaginado } = require("./consultaListado");
const { ESTADOS_APROBADA } = require("../dominio/valorOrdenCompra");
const { DESTINO_REQUISICION_SQL } = require("./destinoRequisicion");
const { RECIBIDO_LINEA_OC_SQL } = require("./recibidoOc");

async function contarPorAnio(pool, anio) {
  const [filas] = await pool.query(
    "SELECT COUNT(*) AS total FROM ordenes_compra WHERE numero_oc LIKE ?",
    [`OC-${anio}-%`]
  );
  return filas[0].total;
}

async function buscarPorNumero(pool, numero) {
  const [filas] = await pool.query("SELECT id FROM ordenes_compra WHERE numero_oc = ?", [numero]);
  return filas[0] || null;
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO ordenes_compra (numero_oc, requisicion_id, proveedor_id, estado, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [datos.numero_oc, datos.requisicion_id, datos.proveedor_id, datos.estado, datos.created_by]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM ordenes_compra WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Página de la lista (más recientes primero) con búsqueda por texto y estado;
// trae resueltos los nombres que la tabla muestra. Devuelve { filas, total }.
async function listar(pool, { limite, offset, q, estado }) {
  return listarPaginado(pool, {
    columnas: `oc.*, pr.razon_social AS proveedor_nombre, r.numero_requisicion,
      p.codigo_pry AS proyecto_codigo, ${DESTINO_REQUISICION_SQL} AS destino`,
    desde: `FROM ordenes_compra oc
       LEFT JOIN proveedores pr ON pr.id = oc.proveedor_id
       LEFT JOIN requisiciones r ON r.id = oc.requisicion_id
       LEFT JOIN proyectos p ON p.id = r.proyecto_id`,
    condiciones: ["oc.deleted_at IS NULL"],
    q,
    buscarEn: ["oc.numero_oc", "pr.razon_social", "r.numero_requisicion", "p.codigo_pry"],
    filtros: { "oc.estado": estado },
    orden: "oc.id DESC",
    limite,
    offset,
  });
}

// Bloquea la OC mientras se edita o se registra una recepción (Fase 2b).
async function bloquear(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM ordenes_compra WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

// Líneas con código que aún no llegan completas al almacén (lo que está en cuarentena ya
// llegó; lo rechazado vuelve a estar por recibir, recibidoOc.js).
const LINEA_POR_RECIBIR = `oci.inventario_item_id IS NOT NULL
  AND oci.cantidad > ${RECIBIDO_LINEA_OC_SQL("oci")}`;

// OC aprobadas con algo por recibir (pestaña "Por recibir" de Almacén).
async function listarPorRecibir(pool, { limite, offset, q }) {
  return listarPaginado(pool, {
    columnas: `oc.id, oc.numero_oc, oc.estado, DATE_FORMAT(oc.aprobado_en, '%Y-%m-%d') AS aprobada,
      pr.razon_social AS proveedor, r.id AS requisicion_id, r.numero_requisicion,
      ${DESTINO_REQUISICION_SQL} AS codigo_pry,
      (SELECT COUNT(*) FROM orden_compra_items oci WHERE oci.orden_compra_id = oc.id
         AND ${LINEA_POR_RECIBIR}) AS lineas_por_recibir`,
    desde: `FROM ordenes_compra oc
       JOIN proveedores pr ON pr.id = oc.proveedor_id
       JOIN requisiciones r ON r.id = oc.requisicion_id
       LEFT JOIN proyectos p ON p.id = r.proyecto_id`,
    condiciones: [
      "oc.deleted_at IS NULL",
      "oc.estado IN (?)",
      `EXISTS (SELECT 1 FROM orden_compra_items oci WHERE oci.orden_compra_id = oc.id
         AND ${LINEA_POR_RECIBIR})`,
    ],
    parametros: [ESTADOS_APROBADA],
    q,
    buscarEn: ["oc.numero_oc", "pr.razon_social", "r.numero_requisicion", "p.codigo_pry"],
    orden: "oc.aprobado_en, oc.id",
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
  await pool.query(`UPDATE ordenes_compra SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function actualizarEstado(pool, id, estado, { aprobadoPor, aprobadoEn } = {}) {
  if (aprobadoPor) {
    await pool.query(
      "UPDATE ordenes_compra SET estado = ?, aprobado_por = ?, aprobado_en = ? WHERE id = ?",
      [estado, aprobadoPor, aprobadoEn, id]
    );
    return;
  }
  await pool.query("UPDATE ordenes_compra SET estado = ? WHERE id = ?", [estado, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE ordenes_compra SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = {
  bloquear,
  listarPorRecibir,
  contarPorAnio,
  buscarPorNumero,
  crear,
  obtenerPorId,
  listar,
  actualizar,
  actualizarEstado,
  softDelete,
};
