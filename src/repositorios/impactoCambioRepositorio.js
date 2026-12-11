// Respuestas de la evaluación de impacto de los cambios de diseño (Fase 6c), una fila por
// pregunta (UNIQUE cambio_id, pregunta). "conexion" puede ser el pool o la de una transacción.

async function listarPorCambio(conexion, cambioId) {
  const [filas] = await conexion.query(
    `SELECT id, cambio_id, pregunta, respuesta, observaciones FROM cambios_diseno_impacto
      WHERE cambio_id = ? AND deleted_at IS NULL ORDER BY id`,
    [cambioId]
  );
  return filas;
}

// Las de todos los cambios del expediente (para la lista).
async function listarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT i.cambio_id, i.pregunta, i.respuesta FROM cambios_diseno_impacto i
      JOIN cambios_diseno c ON c.id = i.cambio_id
      WHERE c.expediente_id = ? AND i.deleted_at IS NULL`,
    [expedienteId]
  );
  return filas;
}

async function guardarRespuesta(
  conexion,
  cambioId,
  { pregunta, respuesta, observaciones },
  usuarioId
) {
  await conexion.query(
    `INSERT INTO cambios_diseno_impacto
       (cambio_id, pregunta, respuesta, observaciones, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE respuesta = VALUES(respuesta), observaciones = VALUES(observaciones),
       updated_by = VALUES(updated_by), deleted_at = NULL`,
    [cambioId, pregunta, respuesta, observaciones, usuarioId, usuarioId]
  );
}

module.exports = { listarPorCambio, listarPorExpediente, guardarRespuesta };
