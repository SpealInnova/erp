// Ausencias de los operarios (Fase 8a-3, tabla ausencias). Con soft-delete y auditoría como
// toda tabla de negocio; las anuladas se conservan con su estado.
const COLUMNAS = `au.*, u.nombre AS usuario_nombre, u.cargo AS usuario_cargo,
  ud.nombre AS decidido_por_nombre, uc.nombre AS creado_por_nombre,
  (SELECT COUNT(*) FROM archivos_adjuntos aa
    WHERE aa.tabla = 'ausencias' AND aa.registro_id = au.id AND aa.deleted_at IS NULL) AS soportes`;

const DESDE = `FROM ausencias au
  JOIN usuarios u ON u.id = au.usuario_id
  LEFT JOIN usuarios ud ON ud.id = au.decidido_por
  LEFT JOIN usuarios uc ON uc.id = au.created_by`;

const normalizar = (fila) => fila && { ...fila, soportes: Number(fila.soportes) };

async function obtenerPorId(conexion, id) {
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE au.id = ? AND au.deleted_at IS NULL`,
    [id]
  );
  return normalizar(filas[0]) || null;
}

async function buscarPorIdCliente(conexion, idCliente) {
  if (!idCliente) return null;
  const [filas] = await conexion.query(`SELECT ${COLUMNAS} ${DESDE} WHERE au.id_cliente = ?`, [
    idCliente,
  ]);
  return normalizar(filas[0]) || null;
}

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO ausencias
       (usuario_id, tipo, desde, hasta, justificacion, origen, estado, decidido_por, decidido_en,
        id_cliente, registrado_en, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.usuarioId,
      datos.tipo,
      datos.desde,
      datos.hasta,
      datos.justificacion,
      datos.origen,
      datos.estado,
      datos.decididoPor || null,
      datos.decididoEn || null,
      datos.idCliente || null,
      datos.registradoEn,
      datos.creadoPor,
    ]
  );
  return resultado.insertId;
}

// Decide una solicitada (aprobar o rechazar), una sola vez. Devuelve las filas cambiadas.
async function decidir(conexion, id, { estado, respuesta, decididoPor }) {
  const [resultado] = await conexion.query(
    `UPDATE ausencias SET estado = ?, respuesta = ?, decidido_por = ?, decidido_en = NOW(),
            updated_by = ?
      WHERE id = ? AND estado = 'solicitada' AND deleted_at IS NULL`,
    [estado, respuesta || null, decididoPor, decididoPor, id]
  );
  return resultado.affectedRows;
}

// Anula una solicitada o aprobada. Devuelve las filas cambiadas.
async function anular(conexion, id, { respuesta, usuarioId }) {
  const [resultado] = await conexion.query(
    `UPDATE ausencias SET estado = 'anulada', respuesta = ?, decidido_por = ?, decidido_en = NOW(),
            updated_by = ?
      WHERE id = ? AND estado IN ('solicitada', 'aprobada') AND deleted_at IS NULL`,
    [respuesta || null, usuarioId, usuarioId, id]
  );
  return resultado.affectedRows;
}

// Pestaña Ausencias. estado: un estado o 'todas'. desde/hasta: las que se cruzan con el rango.
async function listar(conexion, { estado = "todas", usuarioId, desde, hasta, limite = 300 } = {}) {
  const condiciones = ["au.deleted_at IS NULL"];
  const parametros = [];
  if (estado && estado !== "todas") {
    condiciones.push("au.estado = ?");
    parametros.push(estado);
  }
  if (usuarioId) {
    condiciones.push("au.usuario_id = ?");
    parametros.push(usuarioId);
  }
  if (desde) {
    condiciones.push("au.hasta > ?");
    parametros.push(desde);
  }
  if (hasta) {
    condiciones.push("au.desde < ?");
    parametros.push(hasta);
  }
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE ${condiciones.join(" AND ")}
      ORDER BY au.estado = 'solicitada' DESC, au.desde DESC, au.id DESC LIMIT ?`,
    [...parametros, limite]
  );
  return filas.map(normalizar);
}

// Las aprobadas de esos usuarios que se cruzan con [desde, hasta): descuentan su capacidad.
async function aprobadasEntre(conexion, usuarioIds, desde, hasta) {
  if (!usuarioIds.length) return [];
  const [filas] = await conexion.query(
    `SELECT id, usuario_id, tipo, desde, hasta, estado FROM ausencias
      WHERE usuario_id IN (?) AND estado = 'aprobada' AND deleted_at IS NULL
        AND hasta > ? AND desde < ?`,
    [usuarioIds, desde, hasta]
  );
  return filas;
}

module.exports = {
  obtenerPorId,
  buscarPorIdCliente,
  crear,
  decidir,
  anular,
  listar,
  aprobadasEntre,
};
