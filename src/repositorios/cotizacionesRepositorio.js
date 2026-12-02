const { listarPaginado } = require("./consultaListado");
const { CLIENTE_INCOMPLETO } = require("./clientesRepositorio");
const { VALOR_ITEM_COTIZACION } = require("./tablerosRepositorio");
const {
  CAMPOS_CLIENTE,
  ESTADOS_CON_VALIDEZ,
  ESTADOS_CON_DATOS,
} = require("../dominio/datosObligatorios");

const DE_ITEMS = "FROM cotizacion_items ci WHERE ci.cotizacion_id = q.id";
const HAY_ITEM_EN_CERO = `EXISTS (SELECT 1 ${DE_ITEMS} AND ci.valor_unitario = 0)`;
const DESDE = `FROM cotizaciones q
       LEFT JOIN clientes c ON c.id = q.cliente_id
       LEFT JOIN usuarios u ON u.id = q.asesor_comercial_id`;

// Cifras de la fila y lo necesario para saber qué falta (los datos del cliente
// se agrupan en "cliente": ver aFila).
const COLUMNAS_FILA = [
  "q.*",
  "c.nombre_razon_social AS cliente_nombre",
  "u.nombre AS asesor_nombre",
  `(SELECT COALESCE(SUM(${VALOR_ITEM_COTIZACION}), 0) ${DE_ITEMS}) AS valor`,
  `(SELECT COUNT(*) ${DE_ITEMS}) AS items_total`,
  `(SELECT COUNT(*) ${DE_ITEMS} AND ci.valor_unitario = 0) AS items_en_cero`,
  ...CAMPOS_CLIENTE.map((campo) => `c.${campo} AS cliente__${campo}`),
].join(", ");

function aFila(fila) {
  const datos = { ...fila };
  const cliente = {};
  CAMPOS_CLIENTE.forEach((campo) => {
    cliente[campo] = datos[`cliente__${campo}`];
    delete datos[`cliente__${campo}`];
  });
  return { ...datos, valor: Number(datos.valor), cliente };
}

async function contarPorAnio(pool, anio) {
  const [filas] = await pool.query(
    "SELECT COUNT(*) AS total FROM cotizaciones WHERE numero_cotizacion LIKE ?",
    [`COT-${anio}-%`]
  );
  return filas[0].total;
}

async function buscarPorNumero(pool, numero) {
  const [filas] = await pool.query("SELECT id FROM cotizaciones WHERE numero_cotizacion = ?", [
    numero,
  ]);
  return filas[0] || null;
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO cotizaciones
      (numero_cotizacion, cliente_id, asesor_comercial_id, estado, fecha_validez, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      datos.numero_cotizacion,
      datos.cliente_id,
      datos.asesor_comercial_id,
      datos.estado,
      datos.fecha_validez || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM cotizaciones WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Página de la lista (más recientes primero) con búsqueda por texto y estado;
// trae resueltos los nombres que la tabla muestra. Devuelve { filas, total }.
async function listar(pool, { limite, offset, q, estado, clienteId, conFaltantes = false }) {
  const condiciones = ["q.deleted_at IS NULL"];
  const parametros = [];
  if (conFaltantes) {
    condiciones.push(`((q.estado IN (?) AND q.fecha_validez IS NULL)
      OR (q.estado IN (?) AND (${HAY_ITEM_EN_CERO} OR ${CLIENTE_INCOMPLETO})))`);
    parametros.push(ESTADOS_CON_VALIDEZ, ESTADOS_CON_DATOS);
  }
  const { filas, total } = await listarPaginado(pool, {
    columnas: COLUMNAS_FILA,
    desde: DESDE,
    condiciones,
    parametros,
    q,
    buscarEn: ["q.numero_cotizacion", "c.nombre_razon_social"],
    filtros: { "q.estado": estado, "q.cliente_id": clienteId },
    orden: "q.id DESC",
    limite,
    offset,
  });
  return { filas: filas.map(aFila), total };
}

// Una sola cotización con las columnas de la lista.
async function obtenerFila(pool, id) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_FILA} ${DESDE} WHERE q.id = ? AND q.deleted_at IS NULL`,
    [id]
  );
  return filas[0] ? aFila(filas[0]) : null;
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return;
  }
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const valores = campos.map((campo) => datos[campo]);
  await pool.query(`UPDATE cotizaciones SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function actualizarEstado(pool, id, estado) {
  await pool.query("UPDATE cotizaciones SET estado = ? WHERE id = ?", [estado, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE cotizaciones SET deleted_at = NOW() WHERE id = ?", [id]);
}

// Proyectos vigentes que tienen esta cotización como origen.
async function listarProyectosQueLaUsan(pool, cotizacionId) {
  const [filas] = await pool.query(
    "SELECT id, codigo_pry FROM proyectos WHERE cotizacion_id = ? AND deleted_at IS NULL",
    [cotizacionId]
  );
  return filas;
}

module.exports = {
  contarPorAnio,
  buscarPorNumero,
  crear,
  obtenerPorId,
  listar,
  obtenerFila,
  actualizar,
  actualizarEstado,
  softDelete,
  listarProyectosQueLaUsan,
};
