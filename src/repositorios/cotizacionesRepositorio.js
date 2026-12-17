const { listarPaginado } = require("./consultaListado");
const { CLIENTE_INCOMPLETO } = require("./clientesRepositorio");
const { VALOR_ITEM_COTIZACION } = require("./tablerosRepositorio");
const {
  CAMPOS_CLIENTE,
  ESTADOS_CON_VALIDEZ,
  ESTADOS_CON_DATOS,
  ESTADOS_CON_COSTO,
} = require("../dominio/datosObligatorios");

const DE_ITEMS = "FROM cotizacion_items ci WHERE ci.cotizacion_id = q.id";
const HAY_ITEM_EN_CERO = `EXISTS (SELECT 1 ${DE_ITEMS} AND ci.valor_unitario = 0)`;
// Fase 7d: ítems sin costo estimado (dominio/margenCotizacion.js).
const HAY_ITEM_SIN_COSTO = `EXISTS (SELECT 1 ${DE_ITEMS} AND ci.costo_unitario IS NULL)`;
// Valor de una línea antes de IVA (presupuesto del proyecto, Fase 4: src/dominio/comercialEntrega.js).
const SUBTOTAL_ITEM = "ci.cantidad * ci.valor_unitario * (1 - ci.descuento_porcentaje / 100)";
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
  // Fase 7d: las sumas del margen y del nivel de aprobación (margenCotizacion.completarResumen).
  `(SELECT COUNT(*) ${DE_ITEMS} AND ci.costo_unitario IS NULL) AS items_sin_costo`,
  `(SELECT COALESCE(SUM(${SUBTOTAL_ITEM}), 0) ${DE_ITEMS}) AS venta_neta`,
  `(SELECT COALESCE(SUM(ci.cantidad * ci.costo_unitario), 0) ${DE_ITEMS}) AS costo_estimado`,
  `(SELECT COALESCE(MAX(ci.descuento_porcentaje), 0) ${DE_ITEMS}) AS descuento_max`,
  ...CAMPOS_CLIENTE.map((campo) => `c.${campo} AS cliente__${campo}`),
].join(", ");

function aFila(fila) {
  const datos = { ...fila };
  const cliente = {};
  CAMPOS_CLIENTE.forEach((campo) => {
    cliente[campo] = datos[`cliente__${campo}`];
    delete datos[`cliente__${campo}`];
  });
  return {
    ...datos,
    valor: Number(datos.valor),
    items_sin_costo: Number(datos.items_sin_costo),
    venta_neta: Number(datos.venta_neta),
    costo_estimado: Number(datos.costo_estimado),
    descuento_max: Number(datos.descuento_max),
    cliente,
  };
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
      (numero_cotizacion, cliente_id, proyecto_id, asesor_comercial_id, estado, fecha_validez,
       created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.numero_cotizacion,
      datos.cliente_id,
      datos.proyecto_id || null,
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
      OR (q.estado IN (?) AND (${HAY_ITEM_EN_CERO} OR ${CLIENTE_INCOMPLETO}))
      OR (q.estado IN (?) AND ${HAY_ITEM_SIN_COSTO}))`);
    parametros.push(ESTADOS_CON_VALIDEZ, ESTADOS_CON_DATOS, ESTADOS_CON_COSTO);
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

// Proyectos vigentes que la usan: el suyo (cotizaciones.proyecto_id, Fase 4) y los que la
// tienen como origen (antes de la Fase 4 una cotización podía ser origen de varios).
async function listarProyectosQueLaUsan(pool, cotizacionId) {
  const [filas] = await pool.query(
    `SELECT p.id, p.codigo_pry FROM proyectos p
     WHERE p.deleted_at IS NULL
       AND (p.cotizacion_id = ?
            OR p.id = (SELECT c.proyecto_id FROM cotizaciones c WHERE c.id = ?))
     ORDER BY p.id`,
    [cotizacionId, cotizacionId]
  );
  return filas;
}

// Las cotizaciones del proyecto (Fase 4), con su valor antes y después de IVA. Incluye la de
// origen aunque no esté ligada (proyecto_id NULL: origen de varios proyectos, "por revisar").
async function listarDeProyecto(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT q.id, q.numero_cotizacion, q.estado, q.cliente_id, q.proyecto_id, q.version,
       DATE_FORMAT(q.fecha_validez, '%Y-%m-%d') AS fecha_validez,
       (SELECT COALESCE(SUM(${SUBTOTAL_ITEM}), 0) ${DE_ITEMS}) AS subtotal,
       (SELECT COALESCE(SUM(${VALOR_ITEM_COTIZACION}), 0) ${DE_ITEMS}) AS valor
     FROM cotizaciones q
     WHERE q.deleted_at IS NULL
       AND (q.proyecto_id = ?
            OR q.id = (SELECT p.cotizacion_id FROM proyectos p WHERE p.id = ?))
     ORDER BY q.id`,
    [proyectoId, proyectoId]
  );
  return filas.map((f) => ({ ...f, subtotal: Number(f.subtotal), valor: Number(f.valor) }));
}

// Las líneas de las cotizaciones del proyecto, agrupadas: [{ id, estado, items }].
async function listarConItemsDeProyecto(pool, proyectoId) {
  const [cotizaciones] = await pool.query(
    "SELECT id, estado FROM cotizaciones WHERE proyecto_id = ? AND deleted_at IS NULL",
    [proyectoId]
  );
  if (cotizaciones.length === 0) return [];
  const [items] = await pool.query(
    `SELECT cotizacion_id, cantidad, valor_unitario, costo_unitario, descuento_porcentaje,
       iva_porcentaje
     FROM cotizacion_items WHERE cotizacion_id IN (?)`,
    [cotizaciones.map((c) => c.id)]
  );
  return cotizaciones.map((c) => ({
    ...c,
    items: items.filter((i) => Number(i.cotizacion_id) === Number(c.id)),
  }));
}

// Aceptadas del cliente que no tienen proyecto (para ligarlas a uno).
async function listarAceptadasSinProyecto(pool, clienteId) {
  const [filas] = await pool.query(
    `SELECT q.id, q.numero_cotizacion, q.estado,
       (SELECT COALESCE(SUM(${SUBTOTAL_ITEM}), 0) ${DE_ITEMS}) AS subtotal
     FROM cotizaciones q
     WHERE q.cliente_id = ? AND q.estado = 'aceptada' AND q.proyecto_id IS NULL
       AND q.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM proyectos p
                       WHERE p.cotizacion_id = q.id AND p.deleted_at IS NULL)
     ORDER BY q.id DESC`,
    [clienteId]
  );
  return filas.map((f) => ({ ...f, subtotal: Number(f.subtotal) }));
}

// Las cotizaciones ligadas a un proyecto (filas completas, para la auditoría).
async function listarLigadas(pool, proyectoId) {
  const [filas] = await pool.query(
    "SELECT * FROM cotizaciones WHERE proyecto_id = ? AND deleted_at IS NULL ORDER BY id",
    [proyectoId]
  );
  return filas;
}

async function fijarProyecto(pool, id, proyectoId) {
  await pool.query("UPDATE cotizaciones SET proyecto_id = ? WHERE id = ?", [proyectoId, id]);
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
  listarDeProyecto,
  listarConItemsDeProyecto,
  listarAceptadasSinProyecto,
  listarLigadas,
  fijarProyecto,
};
