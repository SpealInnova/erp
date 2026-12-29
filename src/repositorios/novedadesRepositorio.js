// Novedades de las actividades (Fase 8a, tabla actividad_novedades). Cada fila trae el
// proyecto y la fase de su actividad: archivosAdjuntos y las carpetas de Drive los usan.

const COLUMNAS = `n.*, a.proyecto_id, a.fase, a.descripcion AS actividad_descripcion,
  a.responsable_id AS actividad_responsable_id, p.codigo_pry, p.nombre_proyecto,
  u.nombre AS usuario_nombre, ua.nombre AS atendida_por_nombre,
  (SELECT COUNT(*) FROM archivos_adjuntos aa
    WHERE aa.tabla = 'actividad_novedades' AND aa.registro_id = n.id
      AND aa.deleted_at IS NULL) AS fotos`;

const DESDE = `FROM actividad_novedades n
  JOIN proyecto_actividades a ON a.id = n.actividad_id
  JOIN proyectos p ON p.id = a.proyecto_id
  JOIN usuarios u ON u.id = n.usuario_id
  LEFT JOIN usuarios ua ON ua.id = n.atendida_por`;

async function obtenerPorId(conexion, id) {
  const [filas] = await conexion.query(`SELECT ${COLUMNAS} ${DESDE} WHERE n.id = ?`, [id]);
  return filas[0] || null;
}

async function buscarPorIdCliente(conexion, idCliente) {
  if (!idCliente) return null;
  const [filas] = await conexion.query(`SELECT ${COLUMNAS} ${DESDE} WHERE n.id_cliente = ?`, [
    idCliente,
  ]);
  return filas[0] || null;
}

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO actividad_novedades
       (actividad_id, usuario_id, tipo, descripcion, detiene, registrada_en, id_cliente)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.actividadId,
      datos.usuarioId,
      datos.tipo,
      datos.descripcion,
      datos.detiene ? 1 : 0,
      datos.registradaEn,
      datos.idCliente || null,
    ]
  );
  return resultado.insertId;
}

async function listarPorActividad(conexion, actividadId) {
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE n.actividad_id = ? ORDER BY n.registrada_en DESC, n.id DESC`,
    [actividadId]
  );
  return filas;
}

// Lista de Producción › Novedades. estado: abiertas | atendidas | todas.
async function listar(
  conexion,
  { estado = "abiertas", proyectoId, usuarioId, tipo, limite = 200 }
) {
  const condiciones = ["a.deleted_at IS NULL", "p.deleted_at IS NULL"];
  const parametros = [];
  if (estado === "abiertas") condiciones.push("n.atendida_en IS NULL");
  if (estado === "atendidas") condiciones.push("n.atendida_en IS NOT NULL");
  if (proyectoId) {
    condiciones.push("a.proyecto_id = ?");
    parametros.push(proyectoId);
  }
  if (usuarioId) {
    condiciones.push("n.usuario_id = ?");
    parametros.push(usuarioId);
  }
  if (tipo) {
    condiciones.push("n.tipo = ?");
    parametros.push(tipo);
  }
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE ${condiciones.join(" AND ")}
      ORDER BY n.atendida_en IS NULL DESC, n.detiene DESC, n.registrada_en DESC, n.id DESC
      LIMIT ?`,
    [...parametros, limite]
  );
  return filas;
}

// Responde y marca atendida solo si sigue abierta. Devuelve cuántas filas cambió.
async function atender(conexion, id, { respuesta, atendidaPor }) {
  const [resultado] = await conexion.query(
    `UPDATE actividad_novedades SET respuesta = ?, atendida_por = ?, atendida_en = NOW()
      WHERE id = ? AND atendida_en IS NULL`,
    [respuesta, atendidaPor, id]
  );
  return resultado.affectedRows;
}

// Novedades abiertas por operario (tablero de Producción).
async function contarAbiertasPorUsuario(conexion) {
  const [filas] = await conexion.query(
    `SELECT n.usuario_id, COUNT(*) AS n FROM actividad_novedades n
       JOIN proyecto_actividades a ON a.id = n.actividad_id AND a.deleted_at IS NULL
      WHERE n.atendida_en IS NULL GROUP BY n.usuario_id`
  );
  return Object.fromEntries(filas.map((f) => [f.usuario_id, Number(f.n)]));
}

module.exports = {
  obtenerPorId,
  buscarPorIdCliente,
  crear,
  listarPorActividad,
  listar,
  atender,
  contarAbiertasPorUsuario,
};
