const { contarArchivos } = require("./archivosAdjuntosRepositorio");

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
      (expediente_id, numero, fecha, descripcion, motivo, estado, aprobado_por, aprobado_en,
       reporte_servicio_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      expedienteId,
      datos.numero,
      datos.fecha || null,
      datos.descripcion || null,
      datos.motivo || null,
      datos.estado,
      datos.aprobado_por || null,
      datos.aprobado_en || null,
      datos.reporte_servicio_id || null,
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

// Fase 6c: el cambio bloqueado (FOR UPDATE) mientras se decide o se edita su evaluación de
// impacto, para que las dos cosas no se crucen.
async function bloquear(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM cambios_diseno WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

// Fase 3b: la versión del diseño que dejó el cambio al aprobarse.
async function fijarVersion(conexion, id, version) {
  await conexion.query("UPDATE cambios_diseno SET version_nueva = ? WHERE id = ?", [version, id]);
}

// Con el número del reporte de servicio de origen (falla en campo, Fase 4), cuántos archivos
// tiene (Fase 6b) y el peligro del riesgo afectado (Fase 6c).
async function listarPorExpediente(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT c.*, r.numero_reporte AS reporte_numero, rd.peligro AS riesgo_peligro,
       ${contarArchivos("cambios_diseno", "c")}
     FROM cambios_diseno c
     LEFT JOIN reportes_servicio_tecnico r ON r.id = c.reporte_servicio_id
     LEFT JOIN riesgos_diseno rd ON rd.id = c.riesgo_id
     WHERE c.expediente_id = ? AND c.deleted_at IS NULL ORDER BY c.numero`,
    [expedienteId]
  );
  return filas;
}

// El cambio propuesto que nació de un reporte de servicio (Fase 4), con su expediente.
async function buscarPorReporte(pool, reporteId) {
  const [filas] = await pool.query(
    `SELECT c.id, c.numero, c.estado, c.expediente_id, e.codigo_expediente
     FROM cambios_diseno c
     JOIN expedientes_diseno e ON e.id = c.expediente_id
     WHERE c.reporte_servicio_id = ? AND c.deleted_at IS NULL
     ORDER BY c.id LIMIT 1`,
    [reporteId]
  );
  return filas[0] || null;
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
  bloquear,
  fijarVersion,
  listarPorExpediente,
  buscarPorReporte,
  actualizar,
  softDelete,
};
