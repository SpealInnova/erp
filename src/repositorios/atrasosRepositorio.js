// Atrasos que reportan los operarios en sus tareas (Fase 8a-3, tabla actividad_atrasos). Cada
// fila trae su actividad (proyecto, fase, descripción, fecha de fin y responsable actuales) para
// decidir y avisar.
const COLUMNAS = `t.id, t.actividad_id, t.usuario_id, t.causa, t.justificacion,
  DATE_FORMAT(t.fecha_fin_propuesta, '%Y-%m-%d') AS fecha_fin_propuesta,
  t.registrado_en, t.recibido_en, t.sin_conexion, t.id_cliente, t.estado, t.respuesta,
  t.decidido_por, t.decidido_en,
  a.proyecto_id, a.fase, a.descripcion AS actividad_descripcion,
  a.responsable_id AS actividad_responsable_id,
  DATE_FORMAT(a.fecha_fin, '%Y-%m-%d') AS actividad_fecha_fin,
  p.codigo_pry, p.nombre_proyecto,
  u.nombre AS usuario_nombre, ud.nombre AS decidido_por_nombre`;

const DESDE = `FROM actividad_atrasos t
  JOIN proyecto_actividades a ON a.id = t.actividad_id
  JOIN proyectos p ON p.id = a.proyecto_id
  JOIN usuarios u ON u.id = t.usuario_id
  LEFT JOIN usuarios ud ON ud.id = t.decidido_por`;

async function obtenerPorId(conexion, id) {
  const [filas] = await conexion.query(`SELECT ${COLUMNAS} ${DESDE} WHERE t.id = ?`, [id]);
  return filas[0] || null;
}

async function buscarPorIdCliente(conexion, idCliente) {
  if (!idCliente) return null;
  const [filas] = await conexion.query(`SELECT ${COLUMNAS} ${DESDE} WHERE t.id_cliente = ?`, [
    idCliente,
  ]);
  return filas[0] || null;
}

// El atraso por decidir de la tarea, si hay.
async function reportadoDeActividad(conexion, actividadId) {
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE t.actividad_id = ? AND t.estado = 'reportado'
      ORDER BY t.id DESC LIMIT 1`,
    [actividadId]
  );
  return filas[0] || null;
}

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO actividad_atrasos
       (actividad_id, usuario_id, causa, justificacion, fecha_fin_propuesta, registrado_en,
        sin_conexion, id_cliente)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.actividadId,
      datos.usuarioId,
      datos.causa,
      datos.justificacion,
      datos.fechaFinPropuesta,
      datos.registradoEn,
      datos.sinConexion ? 1 : 0,
      datos.idCliente || null,
    ]
  );
  return resultado.insertId;
}

// El atraso bloqueado (FOR UPDATE) para decidirlo una sola vez.
async function bloquear(conexion, id) {
  const [filas] = await conexion.query("SELECT * FROM actividad_atrasos WHERE id = ? FOR UPDATE", [
    id,
  ]);
  return filas[0] || null;
}

async function decidir(conexion, id, { estado, respuesta, decididoPor }) {
  const [resultado] = await conexion.query(
    `UPDATE actividad_atrasos SET estado = ?, respuesta = ?, decidido_por = ?, decidido_en = NOW()
      WHERE id = ? AND estado = 'reportado'`,
    [estado, respuesta || null, decididoPor, id]
  );
  return resultado.affectedRows;
}

// estado: 'reportado' (por decidir), 'decididos' o 'todos'. actividadId o usuarioId opcionales.
async function listar(
  conexion,
  { estado = "reportado", actividadId, usuarioId, limite = 200 } = {}
) {
  const condiciones = ["a.deleted_at IS NULL", "p.deleted_at IS NULL"];
  const parametros = [];
  if (estado === "reportado") condiciones.push("t.estado = 'reportado'");
  if (estado === "decididos") condiciones.push("t.estado <> 'reportado'");
  if (actividadId) {
    condiciones.push("t.actividad_id = ?");
    parametros.push(actividadId);
  }
  if (usuarioId) {
    condiciones.push("t.usuario_id = ?");
    parametros.push(usuarioId);
  }
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE ${condiciones.join(" AND ")}
      ORDER BY t.estado = 'reportado' DESC, t.registrado_en DESC, t.id DESC LIMIT ?`,
    [...parametros, limite]
  );
  return filas;
}

module.exports = {
  obtenerPorId,
  buscarPorIdCliente,
  reportadoDeActividad,
  crear,
  bloquear,
  decidir,
  listar,
};
