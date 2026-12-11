const { contarArchivos } = require("./archivosAdjuntosRepositorio");

async function crear(pool, expedienteId, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO verificaciones
      (expediente_id, requisito_id, requisito_verificado, salida_id, metodo, criterio, resultado,
       evidencia, responsable_id, fecha, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      expedienteId,
      datos.requisito_id,
      datos.requisito_verificado,
      datos.salida_id || null,
      datos.metodo || null,
      datos.criterio || null,
      datos.resultado || null,
      datos.evidencia || null,
      datos.responsable_id || null,
      datos.fecha || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM verificaciones WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Con cuántos archivos tiene cada registro (Fase 6b).
async function listarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT v.*, ${contarArchivos("verificaciones", "v")} FROM verificaciones v
     WHERE v.expediente_id = ? AND v.deleted_at IS NULL ORDER BY v.id`,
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
  await pool.query(`UPDATE verificaciones SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE verificaciones SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = { crear, obtenerPorId, listarPorExpediente, actualizar, softDelete };
