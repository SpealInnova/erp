const { contarArchivos } = require("./archivosAdjuntosRepositorio");

async function crear(pool, expedienteId, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO salidas_diseno
      (expediente_id, salida, codigo_version, responsable_id, fecha, relacion_entrada, estado,
       created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      expedienteId,
      datos.salida,
      datos.codigo_version || null,
      datos.responsable_id,
      datos.fecha || null,
      datos.relacion_entrada || null,
      datos.estado || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM salidas_diseno WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Con cuántos archivos tiene cada registro (Fase 6b).
async function listarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT s.*, ${contarArchivos("salidas_diseno", "s")} FROM salidas_diseno s
     WHERE s.expediente_id = ? AND s.deleted_at IS NULL ORDER BY s.id`,
    [expedienteId]
  );
  return filas;
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return;
  }
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const valores = campos.map((campo) => datos[campo]);
  await pool.query(`UPDATE salidas_diseno SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE salidas_diseno SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = { crear, obtenerPorId, listarPorExpediente, actualizar, softDelete };
