async function crear(pool, { tabla, registroId, nombreArchivo, mimeType, tamanoBytes, driveFileId, driveEnlace, subidoPor, idCliente }) {
  const [resultado] = await pool.query(
    `INSERT INTO archivos_adjuntos
       (tabla, registro_id, nombre_archivo, mime_type, tamano_bytes, drive_file_id, drive_enlace, subido_por, id_cliente)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [tabla, registroId, nombreArchivo, mimeType, tamanoBytes, driveFileId, driveEnlace || null, subidoPor || null, idCliente || null]
  );
  return resultado.insertId;
}

// Fase 8a: la foto que ya llegó con ese código del celular (aunque se haya quitado después).
async function buscarPorIdCliente(pool, idCliente) {
  const [filas] = await pool.query("SELECT * FROM archivos_adjuntos WHERE id_cliente = ?", [
    idCliente,
  ]);
  return filas[0] || null;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM archivos_adjuntos WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

async function listarPorRegistro(pool, tabla, registroId) {
  const [filas] = await pool.query(
    `SELECT aa.*, u.nombre AS subido_por_nombre
     FROM archivos_adjuntos aa
     LEFT JOIN usuarios u ON u.id = aa.subido_por
     WHERE aa.tabla = ? AND aa.registro_id = ? AND aa.deleted_at IS NULL
     ORDER BY aa.created_at, aa.id`,
    [tabla, registroId]
  );
  return filas;
}

async function softDelete(pool, id) {
  await pool.query("UPDATE archivos_adjuntos SET deleted_at = NOW() WHERE id = ?", [id]);
}

// Columna "archivos": cuántos archivos vivos tiene cada registro de la consulta (Fase 6b). La
// tabla y el alias son de código (no del usuario).
function contarArchivos(tabla, alias) {
  return `(SELECT COUNT(*) FROM archivos_adjuntos aa
           WHERE aa.tabla = '${tabla}' AND aa.registro_id = ${alias}.id
             AND aa.deleted_at IS NULL) AS archivos`;
}

module.exports = {
  crear,
  buscarPorIdCliente,
  obtenerPorId,
  listarPorRegistro,
  softDelete,
  contarArchivos,
};
