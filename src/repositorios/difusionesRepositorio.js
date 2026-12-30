// Mensajes de difusión (tablas difusiones y difusion_destinatarios, migraciones 147 y 148).
// Sin correos ni documentos de las personas: solo nombre y cargo.
const COLUMNAS = `d.id, d.titulo, d.mensaje, d.destino, d.cargos, d.enviar_correo, d.estado,
  d.retirada_por, d.retirada_en, d.motivo_retiro, d.created_by, d.created_at,
  uc.nombre AS enviado_por_nombre, uc.cargo AS enviado_por_cargo,
  ur.nombre AS retirada_por_nombre,
  (SELECT COUNT(*) FROM difusion_destinatarios dd WHERE dd.difusion_id = d.id) AS destinatarios,
  (SELECT COUNT(*) FROM difusion_destinatarios dd
    WHERE dd.difusion_id = d.id AND dd.entendido_en IS NOT NULL) AS entendidos`;

const DESDE = `FROM difusiones d
  JOIN usuarios uc ON uc.id = d.created_by
  LEFT JOIN usuarios ur ON ur.id = d.retirada_por`;

function listaDeCargos(valor) {
  if (!valor) return [];
  if (Array.isArray(valor)) return valor;
  try {
    const lista = JSON.parse(valor);
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

const normalizar = (fila) =>
  fila && {
    ...fila,
    cargos: listaDeCargos(fila.cargos),
    enviar_correo: Boolean(fila.enviar_correo),
    destinatarios: Number(fila.destinatarios),
    entendidos: Number(fila.entendidos),
  };

async function crear(conexion, datos) {
  const [resultado] = await conexion.query(
    `INSERT INTO difusiones (titulo, mensaje, destino, cargos, enviar_correo, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      datos.titulo,
      datos.mensaje,
      datos.destino,
      datos.destino === "cargos" ? JSON.stringify(datos.cargos) : null,
      datos.enviarCorreo ? 1 : 0,
      datos.creadoPor,
    ]
  );
  return resultado.insertId;
}

async function agregarDestinatarios(conexion, difusionId, usuarioIds) {
  if (!usuarioIds.length) return;
  await conexion.query("INSERT INTO difusion_destinatarios (difusion_id, usuario_id) VALUES ?", [
    usuarioIds.map((id) => [difusionId, id]),
  ]);
}

async function obtenerPorId(conexion, id) {
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE d.id = ? AND d.deleted_at IS NULL`,
    [id]
  );
  return normalizar(filas[0]) || null;
}

// Los enviados, del más nuevo al más antiguo (creadoPor: solo los de esa persona).
async function listar(conexion, { creadoPor = null, limite = 200 } = {}) {
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} ${DESDE}
      WHERE d.deleted_at IS NULL${creadoPor ? " AND d.created_by = ?" : ""}
      ORDER BY d.created_at DESC, d.id DESC LIMIT ?`,
    creadoPor ? [creadoPor, limite] : [limite]
  );
  return filas.map(normalizar);
}

// La constancia: a quién le llegó y cuándo dio "Entendido" (pendientes primero).
async function listarDestinatarios(conexion, difusionId) {
  const [filas] = await conexion.query(
    `SELECT dd.id, dd.usuario_id, u.nombre, u.cargo, dd.entendido_en
       FROM difusion_destinatarios dd JOIN usuarios u ON u.id = dd.usuario_id
      WHERE dd.difusion_id = ?
      ORDER BY dd.entendido_en IS NOT NULL, dd.entendido_en, u.nombre`,
    [difusionId]
  );
  return filas;
}

async function obtenerDestinatario(conexion, difusionId, usuarioId) {
  const [filas] = await conexion.query(
    `SELECT id, difusion_id, usuario_id, entendido_en FROM difusion_destinatarios
      WHERE difusion_id = ? AND usuario_id = ?`,
    [difusionId, usuarioId]
  );
  return filas[0] || null;
}

// Los vigentes que el usuario aún no ha dado por entendidos, del más antiguo al más nuevo.
async function listarPendientesDe(conexion, usuarioId) {
  const [filas] = await conexion.query(
    `SELECT d.id, d.titulo, d.mensaje, d.created_at, uc.nombre AS enviado_por_nombre,
            uc.cargo AS enviado_por_cargo
       FROM difusion_destinatarios dd
       JOIN difusiones d ON d.id = dd.difusion_id
       JOIN usuarios uc ON uc.id = d.created_by
      WHERE dd.usuario_id = ? AND dd.entendido_en IS NULL
        AND d.estado = 'vigente' AND d.deleted_at IS NULL
      ORDER BY d.created_at, d.id`,
    [usuarioId]
  );
  return filas;
}

// Marca el "Entendido" una sola vez. Devuelve las filas cambiadas (0 si ya estaba).
async function marcarEntendido(conexion, destinatarioId, hora) {
  const [resultado] = await conexion.query(
    "UPDATE difusion_destinatarios SET entendido_en = ? WHERE id = ? AND entendido_en IS NULL",
    [hora, destinatarioId]
  );
  return resultado.affectedRows;
}

// Retira un mensaje vigente. Devuelve las filas cambiadas (0 si ya estaba retirado).
async function retirar(conexion, id, { motivo, usuarioId }) {
  const [resultado] = await conexion.query(
    `UPDATE difusiones SET estado = 'retirada', retirada_por = ?, retirada_en = NOW(),
            motivo_retiro = ?, updated_by = ?
      WHERE id = ? AND estado = 'vigente' AND deleted_at IS NULL`,
    [usuarioId, motivo, usuarioId, id]
  );
  return resultado.affectedRows;
}

module.exports = {
  crear,
  agregarDestinatarios,
  obtenerPorId,
  listar,
  listarDestinatarios,
  obtenerDestinatario,
  listarPendientesDe,
  marcarEntendido,
  retirar,
};
