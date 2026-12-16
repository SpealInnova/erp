// Líneas de la lista de materiales (BOM) del expediente (Fase 2c). Con código, la
// descripción y la unidad son las del inventario; sin código (material nuevo),
// las de la línea. "pedido" suma las líneas de requisiciones no eliminadas.
// Desde la Fase 3a el expediente es de un modelo y lo usan varios proyectos: la cantidad
// es por equipo y cada proyecto pide la suya (cantidad × sus equipos del modelo). Las
// consultas "de proyecto" traen "equipos" (cantidad del modelo en el proyecto, NULL si no
// lo lleva) y "pedido" de ese proyecto; las del expediente, lo pedido en todos.

// "excluir" deja fuera una requisición (la que se está editando).
const PEDIDO = `(SELECT COALESCE(SUM(ri.cantidad), 0) FROM requisicion_items ri
     JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
     WHERE ri.bom_item_id = b.id AND r.id <> ?)`;

// Parámetros: [proyectoId, excluir].
const PEDIDO_PROYECTO = `(SELECT COALESCE(SUM(ri.cantidad), 0) FROM requisicion_items ri
     JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
     WHERE ri.bom_item_id = b.id AND r.proyecto_id = ? AND r.id <> ?)`;

// Parámetro: [proyectoId].
const EQUIPOS_PROYECTO = `(SELECT m.cantidad FROM proyecto_modelos m
     WHERE m.proyecto_id = ? AND m.expediente_id = b.expediente_id AND m.deleted_at IS NULL
     LIMIT 1)`;

const COLUMNAS_BASE = `b.id, b.expediente_id, b.inventario_item_id, b.cantidad, b.observaciones,
  b.cambio_id, b.created_at, b.updated_at,
  COALESCE(ii.descripcion, b.descripcion) AS descripcion,
  COALESCE(ii.unidad, b.unidad) AS unidad,
  ii.codigo, ii.tipo AS tipo_item, ii.cantidad AS en_almacen,
  cd.numero AS cambio_numero,
  e.codigo_expediente, e.estado_liberacion, e.proyecto_id, e.modelo, e.version_diseno,
  e.codigo_diseno`;

// Parámetros: [excluir].
const COLUMNAS = `${COLUMNAS_BASE}, ${PEDIDO} AS pedido`;

// Parámetros: [proyectoId, excluir, proyectoId].
const COLUMNAS_PROYECTO = `${COLUMNAS_BASE}, ${PEDIDO_PROYECTO} AS pedido,
  ${EQUIPOS_PROYECTO} AS equipos`;

const DESDE = `FROM bom_items b
  JOIN expedientes_diseno e ON e.id = b.expediente_id
  LEFT JOIN inventario_items ii ON ii.id = b.inventario_item_id
  LEFT JOIN cambios_diseno cd ON cd.id = b.cambio_id`;

const aNumeros = (f) => ({
  ...f,
  cantidad: Number(f.cantidad),
  pedido: Number(f.pedido),
  en_almacen: f.en_almacen === null ? null : Number(f.en_almacen),
  ...(f.equipos === undefined ? {} : { equipos: f.equipos === null ? null : Number(f.equipos) }),
});

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO bom_items
       (expediente_id, inventario_item_id, descripcion, unidad, cantidad, observaciones,
        cambio_id, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.expediente_id,
      datos.inventario_item_id || null,
      datos.inventario_item_id ? null : datos.descripcion,
      datos.inventario_item_id ? null : datos.unidad,
      datos.cantidad,
      datos.observaciones || null,
      datos.cambio_id || null,
      datos.usuario_id,
      datos.usuario_id,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id, { excluirRequisicionId = 0 } = {}) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE b.id = ? AND b.deleted_at IS NULL`,
    [excluirRequisicionId, id]
  );
  return filas[0] ? aNumeros(filas[0]) : null;
}

async function listarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE}
     WHERE b.expediente_id = ? AND b.deleted_at IS NULL ORDER BY b.id`,
    [0, expedienteId]
  );
  return filas.map(aNumeros);
}

// Las líneas de los modelos (expedientes liberados, no eliminados) de un proyecto, con
// sus equipos y lo pedido por el proyecto.
async function listarLiberadasDeProyecto(pool, proyectoId, liberados) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_PROYECTO} ${DESDE}
     JOIN proyecto_modelos m ON m.expediente_id = b.expediente_id AND m.proyecto_id = ?
       AND m.deleted_at IS NULL
     WHERE e.deleted_at IS NULL AND e.estado_liberacion IN (?) AND b.deleted_at IS NULL
     ORDER BY m.id, b.id`,
    [proyectoId, 0, proyectoId, proyectoId, liberados]
  );
  return filas.map(aNumeros);
}

// ¿El proyecto tiene BOM? (algún modelo con el expediente liberado y con líneas)
async function proyectoTieneBom(pool, proyectoId, liberados) {
  const [filas] = await pool.query(
    `SELECT EXISTS(SELECT 1 FROM bom_items b
       JOIN expedientes_diseno e ON e.id = b.expediente_id
       JOIN proyecto_modelos m ON m.expediente_id = e.id AND m.deleted_at IS NULL
      WHERE m.proyecto_id = ? AND e.deleted_at IS NULL AND e.estado_liberacion IN (?)
        AND b.deleted_at IS NULL) AS tiene`,
    [proyectoId, liberados]
  );
  return Boolean(Number(filas[0].tiene));
}

/**
 * Lo pedido por cada proyecto que usa el modelo, línea por línea de la BOM del
 * expediente: [{ bom_item_id, proyecto_id, codigo_pry, activo, equipos, pedido }].
 * "bomItemId" la limita a una línea.
 */
async function pedidosPorProyecto(pool, expedienteId, { bomItemId = null } = {}) {
  const [filas] = await pool.query(
    `SELECT b.id AS bom_item_id, m.proyecto_id, p.codigo_pry, m.cantidad AS equipos,
       (p.estado NOT IN ('cerrado', 'cancelado')) AS activo,
       (SELECT COALESCE(SUM(ri.cantidad), 0) FROM requisicion_items ri
          JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
          WHERE ri.bom_item_id = b.id AND r.proyecto_id = m.proyecto_id) AS pedido
     FROM bom_items b
     JOIN proyecto_modelos m ON m.expediente_id = b.expediente_id AND m.deleted_at IS NULL
     JOIN proyectos p ON p.id = m.proyecto_id AND p.deleted_at IS NULL
     WHERE b.expediente_id = ? AND b.deleted_at IS NULL${bomItemId ? " AND b.id = ?" : ""}
     ORDER BY b.id, m.id`,
    bomItemId ? [expedienteId, bomItemId] : [expedienteId]
  );
  return filas.map((f) => ({
    ...f,
    equipos: Number(f.equipos),
    pedido: Number(f.pedido),
    activo: Boolean(Number(f.activo)),
  }));
}

// Bloquea líneas (FOR UPDATE, en orden de id) dentro de una transacción. Debe ser la
// primera lectura de la transacción: así lo que se lea después (lo pedido) ya
// incluye lo que otra transacción guardó mientras se esperaba el bloqueo.
async function bloquear(conexion, ids) {
  if (ids.length === 0) return;
  const ordenados = [...new Set(ids.map(Number))].sort((a, b) => a - b);
  await conexion.query("SELECT id FROM bom_items WHERE id IN (?) ORDER BY id FOR UPDATE", [
    ordenados,
  ]);
}

// Varias líneas por id, para la requisición de un proyecto: con sus equipos en el
// proyecto y lo que el proyecto ya pidió (sin contar una requisición).
async function obtenerVarias(pool, ids, { proyectoId, excluirRequisicionId = 0 }) {
  if (ids.length === 0) return new Map();
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_PROYECTO} ${DESDE} WHERE b.id IN (?) AND b.deleted_at IS NULL`,
    [proyectoId, excluirRequisicionId, proyectoId, ids]
  );
  return new Map(filas.map((f) => [Number(f.id), aNumeros(f)]));
}

async function actualizar(pool, id, datos) {
  await pool.query(
    `UPDATE bom_items
       SET inventario_item_id = ?, descripcion = ?, unidad = ?, cantidad = ?, observaciones = ?,
           cambio_id = ?, updated_by = ?
     WHERE id = ?`,
    [
      datos.inventario_item_id || null,
      datos.inventario_item_id ? null : datos.descripcion,
      datos.inventario_item_id ? null : datos.unidad,
      datos.cantidad,
      datos.observaciones || null,
      datos.cambio_id || null,
      datos.usuario_id,
      id,
    ]
  );
}

async function softDelete(pool, id, usuarioId) {
  await pool.query("UPDATE bom_items SET deleted_at = NOW(), updated_by = ? WHERE id = ?", [
    usuarioId,
    id,
  ]);
}

// La OC le puso código a líneas de requisición de "material nuevo": sus líneas de
// la BOM sin código lo toman. Devuelve [{ id, expediente_id, inventario_item_id }].
async function heredarCodigos(conexion, codigos) {
  const heredadas = [];
  for (const { id: requisicionItemId, inventarioItemId } of codigos) {
    const [filas] = await conexion.query(
      `SELECT b.id, b.expediente_id FROM bom_items b
         JOIN requisicion_items ri ON ri.bom_item_id = b.id
        WHERE ri.id = ? AND b.inventario_item_id IS NULL AND b.deleted_at IS NULL`,
      [requisicionItemId]
    );
    for (const fila of filas) {
      await conexion.query(
        "UPDATE bom_items SET inventario_item_id = ? WHERE id = ? AND inventario_item_id IS NULL",
        [inventarioItemId, fila.id]
      );
      heredadas.push({ ...fila, inventario_item_id: inventarioItemId });
    }
  }
  return heredadas;
}

// Resumen para la ficha del expediente: líneas y líneas con algo por pedir en alguno de
// los proyectos activos que usan el modelo.
async function resumenPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT COUNT(*) AS lineas,
       COALESCE(SUM(EXISTS(
         SELECT 1 FROM proyecto_modelos m
           JOIN proyectos p ON p.id = m.proyecto_id AND p.deleted_at IS NULL
             AND p.estado NOT IN ('cerrado', 'cancelado')
          WHERE m.expediente_id = b.expediente_id AND m.deleted_at IS NULL
            AND b.cantidad * m.cantidad > (
              SELECT COALESCE(SUM(ri.cantidad), 0) FROM requisicion_items ri
                JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
               WHERE ri.bom_item_id = b.id AND r.proyecto_id = m.proyecto_id))), 0) AS por_pedir
     FROM bom_items b WHERE b.expediente_id = ? AND b.deleted_at IS NULL`,
    [expedienteId]
  );
  return { lineas: Number(filas[0].lineas), por_pedir: Number(filas[0].por_pedir) };
}

module.exports = {
  crear,
  obtenerPorId,
  listarPorExpediente,
  listarLiberadasDeProyecto,
  proyectoTieneBom,
  pedidosPorProyecto,
  bloquear,
  obtenerVarias,
  actualizar,
  softDelete,
  heredarCodigos,
  resumenPorExpediente,
};
