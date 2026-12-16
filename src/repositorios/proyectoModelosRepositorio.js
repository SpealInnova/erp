// Modelos del proyecto (Fase 3a): qué expediente (modelo) lleva y cuántos equipos.

const COLUMNAS = `m.id, m.proyecto_id, m.expediente_id, m.cantidad, m.created_at, m.updated_at,
  e.codigo_expediente, e.codigo_diseno, e.producto_nombre, e.modelo, e.estado_liberacion,
  e.version_diseno, e.restricciones_liberacion,
  e.proyecto_id AS proyecto_origen_id, po.codigo_pry AS proyecto_origen_codigo`;

const DESDE = `FROM proyecto_modelos m
  JOIN expedientes_diseno e ON e.id = m.expediente_id
  JOIN proyectos po ON po.id = e.proyecto_id`;

const aNumeros = (f) => (f ? { ...f, cantidad: Number(f.cantidad) } : null);

async function listarDeProyecto(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE}
     WHERE m.proyecto_id = ? AND m.deleted_at IS NULL AND e.deleted_at IS NULL
     ORDER BY m.id`,
    [proyectoId]
  );
  return filas.map(aNumeros);
}

async function obtener(pool, proyectoId, id) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE}
     WHERE m.id = ? AND m.proyecto_id = ? AND m.deleted_at IS NULL AND e.deleted_at IS NULL`,
    [id, proyectoId]
  );
  return aNumeros(filas[0]);
}

async function buscarPorExpediente(pool, proyectoId, expedienteId) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} ${DESDE}
     WHERE m.proyecto_id = ? AND m.expediente_id = ? AND m.deleted_at IS NULL`,
    [proyectoId, expedienteId]
  );
  return aNumeros(filas[0]);
}

// Bloquea la línea hasta el fin de la transacción: registrar equipos, cambiar la cantidad o
// quitarla se hacen de a uno, para no pasar la cantidad.
async function bloquear(conexion, id) {
  await conexion.query("SELECT id FROM proyecto_modelos WHERE id = ? FOR UPDATE", [id]);
}

async function crear(pool, { proyectoId, expedienteId, cantidad, usuarioId }) {
  const [resultado] = await pool.query(
    `INSERT INTO proyecto_modelos (proyecto_id, expediente_id, cantidad, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?)`,
    [proyectoId, expedienteId, cantidad, usuarioId, usuarioId]
  );
  return resultado.insertId;
}

async function actualizarCantidad(pool, id, cantidad, usuarioId) {
  await pool.query("UPDATE proyecto_modelos SET cantidad = ?, updated_by = ? WHERE id = ?", [
    cantidad,
    usuarioId,
    id,
  ]);
}

async function softDelete(pool, id, usuarioId) {
  await pool.query("UPDATE proyecto_modelos SET deleted_at = NOW(), updated_by = ? WHERE id = ?", [
    usuarioId,
    id,
  ]);
}

// Proyectos que usan un expediente (modelo), con la cantidad y los equipos registrados.
async function listarProyectosDeExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT m.id, m.proyecto_id, m.cantidad, p.codigo_pry, p.nombre_proyecto, p.estado,
       (SELECT COUNT(*) FROM equipos q WHERE q.expediente_id = m.expediente_id
          AND q.proyecto_id = m.proyecto_id AND q.deleted_at IS NULL) AS registrados
     FROM proyecto_modelos m
     JOIN proyectos p ON p.id = m.proyecto_id AND p.deleted_at IS NULL
     WHERE m.expediente_id = ? AND m.deleted_at IS NULL
     ORDER BY m.id`,
    [expedienteId]
  );
  return filas.map((f) => ({
    ...f,
    cantidad: Number(f.cantidad),
    registrados: Number(f.registrados),
  }));
}

// Líneas de requisiciones del proyecto que salen de la BOM de un expediente.
async function contarPedidas(pool, proyectoId, expedienteId) {
  const [filas] = await pool.query(
    `SELECT COUNT(*) AS n FROM requisicion_items ri
     JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
     JOIN bom_items b ON b.id = ri.bom_item_id
     WHERE r.proyecto_id = ? AND b.expediente_id = ?`,
    [proyectoId, expedienteId]
  );
  return Number(filas[0].n);
}

/**
 * Lo que necesita estadoDeModelos (dominio/modelosProyecto.js) para un proyecto: sus
 * líneas, sus equipos con expediente y las FAT de esos equipos.
 */
async function datosParaFases(pool, proyectoId) {
  const [lineas] = await pool.query(
    `SELECT m.id, m.expediente_id, m.cantidad, e.estado_liberacion
     FROM proyecto_modelos m
     JOIN expedientes_diseno e ON e.id = m.expediente_id AND e.deleted_at IS NULL
     WHERE m.proyecto_id = ? AND m.deleted_at IS NULL ORDER BY m.id`,
    [proyectoId]
  );
  const [equipos] = await pool.query(
    `SELECT id, expediente_id FROM equipos
     WHERE proyecto_id = ? AND expediente_id IS NOT NULL AND deleted_at IS NULL ORDER BY id`,
    [proyectoId]
  );
  const [fats] = await pool.query(
    `SELECT f.id, f.equipo_id, DATE_FORMAT(f.fecha, '%Y-%m-%d') AS fecha, f.resultado
     FROM pruebas_fat f
     JOIN equipos q ON q.id = f.equipo_id AND q.deleted_at IS NULL
     WHERE q.proyecto_id = ? AND f.deleted_at IS NULL`,
    [proyectoId]
  );
  return { lineas: lineas.map(aNumeros), equipos, fats };
}

module.exports = {
  listarDeProyecto,
  obtener,
  buscarPorExpediente,
  bloquear,
  crear,
  actualizarCantidad,
  softDelete,
  listarProyectosDeExpediente,
  contarPedidas,
  datosParaFases,
};
