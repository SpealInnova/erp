async function contarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    "SELECT COUNT(*) AS total FROM cambios_diseno WHERE expediente_id = ?",
    [expedienteId]
  );
  return filas[0].total;
}

async function crear(pool, expedienteId, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO cambios_diseno
      (expediente_id, numero, fecha, descripcion, motivo, estado, aprobado_por, aprobado_en, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      expedienteId,
      datos.numero,
      datos.fecha || null,
      datos.descripcion || null,
      datos.motivo || null,
      datos.estado,
      datos.aprobado_por || null,
      datos.aprobado_en || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM cambios_diseno WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Fase 3b: la versión del diseño que dejó el cambio al aprobarse.
async function fijarVersion(conexion, id, version) {
  await conexion.query("UPDATE cambios_diseno SET version_nueva = ? WHERE id = ?", [version, id]);
}

async function listarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    "SELECT * FROM cambios_diseno WHERE expediente_id = ? AND deleted_at IS NULL ORDER BY numero",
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
  await pool.query(`UPDATE cambios_diseno SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

async function softDelete(pool, id) {
  await pool.query("UPDATE cambios_diseno SET deleted_at = NOW() WHERE id = ?", [id]);
}

module.exports = {
  contarPorExpediente,
  crear,
  obtenerPorId,
  fijarVersion,
  listarPorExpediente,
  actualizar,
  softDelete,
};
