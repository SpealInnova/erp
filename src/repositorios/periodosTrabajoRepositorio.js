// Periodos de trabajo de las actividades (Fase 8a, tabla actividad_periodos_trabajo).
// `conexion` puede ser el pool o la conexión de una transacción.

async function obtenerPorId(conexion, id) {
  const [filas] = await conexion.query("SELECT * FROM actividad_periodos_trabajo WHERE id = ?", [
    id,
  ]);
  return filas[0] || null;
}

// El periodo abierto de la actividad (a lo sumo uno). bloquear: FOR UPDATE.
async function obtenerAbierto(conexion, actividadId, { bloquear = false } = {}) {
  const [filas] = await conexion.query(
    `SELECT * FROM actividad_periodos_trabajo WHERE actividad_id = ? AND fin IS NULL
      ORDER BY id DESC LIMIT 1 ${bloquear ? "FOR UPDATE" : ""}`,
    [actividadId]
  );
  return filas[0] || null;
}

// Fin del último periodo cerrado de la actividad: un periodo nuevo no empieza antes.
async function ultimoFin(conexion, actividadId) {
  const [[fila]] = await conexion.query(
    "SELECT MAX(fin) AS fin FROM actividad_periodos_trabajo WHERE actividad_id = ?",
    [actividadId]
  );
  return fila.fin || null;
}

async function buscarPorIdCliente(conexion, idCliente) {
  if (!idCliente) return null;
  const [filas] = await conexion.query(
    "SELECT * FROM actividad_periodos_trabajo WHERE id_cliente = ? OR id_cliente_fin = ? LIMIT 1",
    [idCliente, idCliente]
  );
  return filas[0] || null;
}

async function crear(conexion, { actividadId, usuarioId, inicio, idCliente, sinConexion }) {
  const [resultado] = await conexion.query(
    `INSERT INTO actividad_periodos_trabajo
       (actividad_id, usuario_id, inicio, id_cliente, sin_conexion)
     VALUES (?, ?, ?, ?, ?)`,
    [actividadId, usuarioId, inicio, idCliente || null, sinConexion ? 1 : 0]
  );
  return resultado.insertId;
}

async function cerrar(conexion, id, { fin, idClienteFin, sinConexion }) {
  await conexion.query(
    `UPDATE actividad_periodos_trabajo
        SET fin = ?, id_cliente_fin = ?, cerrado_en = NOW(),
            sin_conexion = sin_conexion OR ?
      WHERE id = ? AND fin IS NULL`,
    [fin, idClienteFin || null, sinConexion ? 1 : 0, id]
  );
}

// Periodos de una actividad, del más antiguo al más reciente, con el nombre de quien trabajó.
async function listarPorActividad(conexion, actividadId) {
  const [filas] = await conexion.query(
    `SELECT pt.id, pt.actividad_id, pt.usuario_id, pt.inicio, pt.fin, pt.sin_conexion,
            u.nombre AS usuario_nombre
       FROM actividad_periodos_trabajo pt
       JOIN usuarios u ON u.id = pt.usuario_id
      WHERE pt.actividad_id = ?
      ORDER BY pt.inicio, pt.id`,
    [actividadId]
  );
  return filas;
}

// Periodos de varias actividades (para sumar el tiempo trabajado de una lista).
async function listarPorActividades(conexion, actividadIds) {
  if (!actividadIds.length) return [];
  const [filas] = await conexion.query(
    `SELECT pt.actividad_id, pt.usuario_id, pt.inicio, pt.fin, u.nombre AS usuario_nombre
       FROM actividad_periodos_trabajo pt JOIN usuarios u ON u.id = pt.usuario_id
      WHERE pt.actividad_id IN (?)`,
    [actividadIds]
  );
  return filas;
}

// Periodos de los operarios que tocan el intervalo [desde, ahora] (horas de hoy y de la semana).
async function listarDesde(conexion, desde) {
  const [filas] = await conexion.query(
    `SELECT usuario_id, actividad_id, inicio, fin FROM actividad_periodos_trabajo
      WHERE fin IS NULL OR fin >= ?`,
    [desde]
  );
  return filas;
}

// Periodos de un operario que tocan el intervalo [desde, ahora] ("Mi semana").
async function listarDeUsuarioDesde(conexion, usuarioId, desde) {
  const [filas] = await conexion.query(
    `SELECT usuario_id, actividad_id, inicio, fin FROM actividad_periodos_trabajo
      WHERE usuario_id = ? AND (fin IS NULL OR fin >= ?)`,
    [usuarioId, desde]
  );
  return filas;
}

// Periodos abiertos de tareas vivas, con la tarea, el proyecto y el operario (avisos de
// periodos olvidados, Fase 8a-2).
async function listarAbiertosConTarea(conexion) {
  const [filas] = await conexion.query(
    `SELECT pt.id, pt.actividad_id, pt.usuario_id, pt.inicio, a.descripcion, a.proyecto_id,
            p.codigo_pry, u.nombre AS usuario_nombre
       FROM actividad_periodos_trabajo pt
       JOIN proyecto_actividades a ON a.id = pt.actividad_id AND a.deleted_at IS NULL
       JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL
       JOIN usuarios u ON u.id = pt.usuario_id
      WHERE pt.fin IS NULL
      ORDER BY pt.inicio, pt.id`
  );
  return filas;
}

// Periodos de las actividades de un proyecto, con la fase y el nombre de quien trabajó
// (Resumen por etapa: horas reales y "Trabajando ahora").
async function listarPorProyecto(conexion, proyectoId) {
  const [filas] = await conexion.query(
    `SELECT pt.actividad_id, pt.usuario_id, pt.inicio, pt.fin, a.fase, a.descripcion,
            u.nombre AS usuario_nombre
       FROM actividad_periodos_trabajo pt
       JOIN proyecto_actividades a ON a.id = pt.actividad_id AND a.deleted_at IS NULL
       JOIN usuarios u ON u.id = pt.usuario_id
      WHERE a.proyecto_id = ?
      ORDER BY pt.inicio, pt.id`,
    [proyectoId]
  );
  return filas;
}

// --- Corrección de tiempos (Fase 8a-3) ---

// El periodo bloqueado (FOR UPDATE), para corregirlo sin cruzarse con Pausar o Finalizar.
async function bloquear(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT * FROM actividad_periodos_trabajo WHERE id = ? FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

// Si [inicio, fin) se cruza con otro periodo del mismo operario (de cualquier tarea). Un periodo
// abierto cuenta hasta ahora.
async function cruzaConOtro(conexion, { usuarioId, periodoId, inicio, fin }) {
  const [[fila]] = await conexion.query(
    `SELECT COUNT(*) AS n FROM actividad_periodos_trabajo
      WHERE usuario_id = ? AND id <> ? AND inicio < ? AND COALESCE(fin, NOW()) > ?`,
    [usuarioId, periodoId, fin, inicio]
  );
  return Number(fila.n) > 0;
}

// Pone el inicio y el fin aprobados; si estaba abierto, queda cerrado.
async function corregir(conexion, id, { inicio, fin }) {
  await conexion.query(
    `UPDATE actividad_periodos_trabajo
        SET inicio = ?, fin = ?, cerrado_en = COALESCE(cerrado_en, NOW())
      WHERE id = ?`,
    [inicio, fin, id]
  );
}

// Periodos de los operarios dados que tocan [desde, hasta) (horas fuera de jornada, para nómina).
async function listarDeUsuariosEntre(conexion, usuarioIds, desde, hasta) {
  if (!usuarioIds.length) return [];
  const [filas] = await conexion.query(
    `SELECT usuario_id, actividad_id, inicio, fin FROM actividad_periodos_trabajo
      WHERE usuario_id IN (?) AND inicio < ? AND (fin IS NULL OR fin > ?)`,
    [usuarioIds, hasta, desde]
  );
  return filas;
}

module.exports = {
  bloquear,
  cruzaConOtro,
  corregir,
  listarDeUsuariosEntre,
  obtenerPorId,
  obtenerAbierto,
  ultimoFin,
  buscarPorIdCliente,
  crear,
  cerrar,
  listarPorActividad,
  listarPorActividades,
  listarDesde,
  listarDeUsuarioDesde,
  listarAbiertosConTarea,
  listarPorProyecto,
};
