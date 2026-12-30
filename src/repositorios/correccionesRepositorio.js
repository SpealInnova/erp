// Correcciones de tiempo que pide el operario sobre un periodo de trabajo (Fase 8a-3, tabla
// periodo_correcciones). Cada fila trae el periodo (inicio y fin actuales) y su actividad.
const COLUMNAS = `c.*, pt.actividad_id, pt.inicio AS inicio_actual, pt.fin AS fin_actual,
  a.proyecto_id, a.fase, a.descripcion AS actividad_descripcion, p.codigo_pry,
  u.nombre AS usuario_nombre, ud.nombre AS decidido_por_nombre`;

const DESDE = `FROM periodo_correcciones c
  JOIN actividad_periodos_trabajo pt ON pt.id = c.periodo_id
  JOIN proyecto_actividades a ON a.id = pt.actividad_id
  JOIN proyectos p ON p.id = a.proyecto_id
  JOIN usuarios u ON u.id = c.usuario_id
  LEFT JOIN usuarios ud ON ud.id = c.decidido_por`;

async function obtenerPorId(conexion, id) {
  const [filas] = await conexion.query(`SELECT ${COLUMNAS} ${DESDE} WHERE c.id = ?`, [id]);
  return filas[0] || null;
}

async function buscarPorIdCliente(conexion, idCliente) {
  if (!idCliente) return null;
  const [filas] = await conexion.query(`SELECT ${COLUMNAS} ${DESDE} WHERE c.id_cliente = ?`, [
    idCliente,
  ]);
  return filas[0] || null;
}

async function solicitadaDePeriodo(conexion, periodoId) {
  const [filas] = await conexion.query(
    `SELECT id FROM periodo_correcciones WHERE periodo_id = ? AND estado = 'solicitada' LIMIT 1`,
    [periodoId]
  );
  return filas[0] || null;
}

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO periodo_correcciones
       (periodo_id, usuario_id, inicio_propuesto, fin_propuesto, justificacion, id_cliente)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      datos.periodoId,
      datos.usuarioId,
      datos.inicio,
      datos.fin,
      datos.justificacion,
      datos.idCliente || null,
    ]
  );
  return resultado.insertId;
}

async function bloquear(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM periodo_correcciones WHERE id = ? FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

async function decidir(conexion, id, { estado, respuesta, decididoPor }) {
  const [resultado] = await conexion.query(
    `UPDATE periodo_correcciones SET estado = ?, respuesta = ?, decidido_por = ?,
            decidido_en = NOW()
      WHERE id = ? AND estado = 'solicitada'`,
    [estado, respuesta || null, decididoPor, id]
  );
  return resultado.affectedRows;
}

// estado: 'solicitada', 'decididas' o 'todas'.
async function listar(
  conexion,
  { estado = "solicitada", usuarioId, actividadId, limite = 200 } = {}
) {
  const condiciones = ["a.deleted_at IS NULL", "p.deleted_at IS NULL"];
  const parametros = [];
  if (estado === "solicitada") condiciones.push("c.estado = 'solicitada'");
  if (estado === "decididas") condiciones.push("c.estado <> 'solicitada'");
  if (usuarioId) {
    condiciones.push("c.usuario_id = ?");
    parametros.push(usuarioId);
  }
  if (actividadId) {
    condiciones.push("pt.actividad_id = ?");
    parametros.push(actividadId);
  }
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE ${condiciones.join(" AND ")}
      ORDER BY c.estado = 'solicitada' DESC, c.recibido_en DESC, c.id DESC LIMIT ?`,
    [...parametros, limite]
  );
  return filas;
}

module.exports = {
  obtenerPorId,
  buscarPorIdCliente,
  solicitadaDePeriodo,
  crear,
  bloquear,
  decidir,
  listar,
};
