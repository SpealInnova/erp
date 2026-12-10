const { listarPaginado } = require("./consultaListado");
const { VALOR_ITEM_COTIZACION } = require("./tablerosRepositorio");
const { CAMPOS_CLIENTE } = require("../dominio/datosObligatorios");

// Al cliente "c" le falta algún dato obligatorio (nombres de campo fijos del
// dominio, nunca un dato del usuario).
const CLIENTE_INCOMPLETO = `(${CAMPOS_CLIENTE.map(
  (campo) => `TRIM(COALESCE(c.${campo}, '')) = ''`
).join(" OR ")})`;

// Cifras de la fila de cada cliente de la página.
const COLUMNAS_FILA = [
  `(SELECT COUNT(*) FROM cotizaciones q WHERE q.cliente_id = c.id AND q.deleted_at IS NULL
      AND q.estado IN ('borrador', 'revision', 'aprobacion', 'enviada')) AS cotizaciones_abiertas`,
  `(SELECT COUNT(*) FROM proyectos p WHERE p.cliente_id = c.id AND p.deleted_at IS NULL
      AND p.estado NOT IN ('cerrado', 'cancelado')) AS proyectos_activos`,
  `(SELECT COALESCE(SUM(${VALOR_ITEM_COTIZACION}), 0) FROM cotizacion_items ci
      JOIN cotizaciones q ON q.id = ci.cotizacion_id
      WHERE q.cliente_id = c.id AND q.deleted_at IS NULL AND q.estado = 'aceptada') AS valor_aceptado`,
].join(", ");

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO clientes
      (nombre_razon_social, tipo_identificacion, numero_identificacion, pais, ciudad,
       direccion, contacto_nombre, contacto_telefono, contacto_email, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.nombre_razon_social,
      datos.tipo_identificacion,
      datos.numero_identificacion,
      datos.pais || null,
      datos.ciudad || null,
      datos.direccion || null,
      datos.contacto_nombre || null,
      datos.contacto_telefono || null,
      datos.contacto_email || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function buscarPorNumeroIdentificacion(pool, numeroIdentificacion, excluirId = null) {
  const params = [numeroIdentificacion];
  let sql = "SELECT id FROM clientes WHERE numero_identificacion = ? AND deleted_at IS NULL";
  if (excluirId) {
    sql += " AND id != ?";
    params.push(excluirId);
  }
  const [filas] = await pool.query(sql, params);
  return filas[0] || null;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query("SELECT * FROM clientes WHERE id = ? AND deleted_at IS NULL", [
    id,
  ]);
  return filas[0] || null;
}

// Página de la lista (más recientes primero) con búsqueda por texto;
// trae resueltos los nombres que la tabla muestra. Devuelve { filas, total }.
async function listar(pool, { limite, offset, q, conFaltantes = false }) {
  return listarPaginado(pool, {
    columnas: `c.*, ${COLUMNAS_FILA}`,
    desde: "FROM clientes c",
    condiciones: ["c.deleted_at IS NULL", ...(conFaltantes ? [CLIENTE_INCOMPLETO] : [])],
    q,
    buscarEn: ["c.nombre_razon_social", "c.numero_identificacion", "c.ciudad"],
    orden: "c.id DESC",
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
  await pool.query(`UPDATE clientes SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE clientes SET deleted_at = NOW() WHERE id = ?", [id]);
}

// Lo que impide eliminar un cliente (Fase 5): sus proyectos, cotizaciones y equipos vivos.
async function contarDocumentos(pool, id) {
  const [filas] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM proyectos WHERE cliente_id = ? AND deleted_at IS NULL) AS proyectos,
       (SELECT COUNT(*) FROM cotizaciones WHERE cliente_id = ? AND deleted_at IS NULL) AS cotizaciones,
       (SELECT COUNT(*) FROM equipos WHERE cliente_id = ? AND deleted_at IS NULL) AS equipos`,
    [id, id, id]
  );
  return Object.fromEntries(Object.entries(filas[0]).map(([k, v]) => [k, Number(v)]));
}

module.exports = {
  CLIENTE_INCOMPLETO,
  crear,
  buscarPorNumeroIdentificacion,
  obtenerPorId,
  listar,
  actualizar,
  softDelete,
  contarDocumentos,
};
