const { HOY_COLOMBIA_SQL: HOY } = require("../dominio/fechaColombia");
const { condicionPeriodo } = require("./periodoTrabajo");

async function crear(pool, proyectoId, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO proyecto_actividades
      (proyecto_id, fase, categoria, descripcion, orden, origen, responsable_id, estado, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      proyectoId,
      datos.fase,
      datos.categoria,
      datos.descripcion,
      datos.orden || 0,
      datos.origen || "plantilla",
      datos.responsable_id || null,
      datos.estado || "pendiente",
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

// es_critica: las de la lista de dominio/actividadesCriticas.js (Fase 7a).
async function crearMuchas(pool, proyectoId, actividades, usuarioId) {
  if (actividades.length === 0) {
    return;
  }
  const valores = actividades.map((actividad) => [
    proyectoId,
    actividad.fase,
    actividad.categoria,
    actividad.descripcion,
    actividad.orden || 0,
    "pendiente",
    actividad.es_critica ? 1 : 0,
    usuarioId || null,
  ]);
  await pool.query(
    `INSERT INTO proyecto_actividades
      (proyecto_id, fase, categoria, descripcion, orden, estado, es_critica, created_by)
     VALUES ?`,
    [valores]
  );
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM proyecto_actividades WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Las de plantilla primero, en su orden; las agregadas a mano después (aunque
// se hayan agregado antes de que la fase recibiera su plantilla).
async function listarPorProyecto(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT * FROM proyecto_actividades WHERE proyecto_id = ? AND deleted_at IS NULL
     ORDER BY origen = 'manual', orden, id`,
    [proyectoId]
  );
  return filas;
}

// Actividades de plantilla ya sembradas en la fase. Las agregadas a mano
// (origen 'manual') no cuentan: no impiden que la fase reciba su plantilla.
async function contarPlantillaPorProyectoYFase(pool, proyectoId, fase) {
  const [filas] = await pool.query(
    `SELECT COUNT(*) AS total FROM proyecto_actividades
     WHERE proyecto_id = ? AND fase = ? AND origen = 'plantilla' AND deleted_at IS NULL`,
    [proyectoId, fase]
  );
  return Number(filas[0].total);
}

// Siguiente posición en la fase: una actividad agregada a mano va al final.
async function siguienteOrden(pool, proyectoId, fase) {
  const [filas] = await pool.query(
    `SELECT COALESCE(MAX(orden), 0) + 1 AS siguiente FROM proyecto_actividades
     WHERE proyecto_id = ? AND fase = ? AND deleted_at IS NULL`,
    [proyectoId, fase]
  );
  return Number(filas[0].siguiente);
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return;
  }
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const valores = campos.map((campo) => datos[campo]);
  await pool.query(`UPDATE proyecto_actividades SET ${asignaciones} WHERE id = ?`, [
    ...valores,
    id,
  ]);
}

// Actualiza solo si sigue en `estado` (decidir una crítica por aprobar, Fase 7a): si otra
// persona ya la decidió no cambia nada. Devuelve cuántas filas cambió.
async function actualizarSiEstado(pool, id, estado, datos) {
  const campos = Object.keys(datos);
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const [resultado] = await pool.query(
    `UPDATE proyecto_actividades SET ${asignaciones}
      WHERE id = ? AND estado = ? AND deleted_at IS NULL`,
    [...campos.map((campo) => datos[campo]), id, estado]
  );
  return resultado.affectedRows;
}

async function softDelete(pool, id) {
  await pool.query("UPDATE proyecto_actividades SET deleted_at = NOW() WHERE id = ?", [id]);
}

// Lo que se le pide al usuario: las actividades pendientes que tiene
// asignadas y las sin responsable de los proyectos que dirige. No cuenta
// proyectos eliminados, cerrados ni cancelados.
// "Pendiente" para el usuario: todo lo no finalizado (pendiente o en curso).
const CONDICION_PENDIENTE = `a.deleted_at IS NULL AND a.estado <> 'completada'
   AND p.deleted_at IS NULL AND p.estado NOT IN ('cerrado', 'cancelado')`;

// La persona (?) es responsable de la etapa de la actividad `a`.
const ES_RESPONSABLE_DE_ETAPA = `EXISTS (
  SELECT 1 FROM proyecto_fase_responsables r
   WHERE r.proyecto_id = a.proyecto_id AND r.fase = a.fase
     AND r.usuario_id = ? AND r.deleted_at IS NULL)`;

// Pendientes de la persona: las suyas y, de las que no tienen responsable,
// las de los proyectos que dirige y las de las etapas de las que es responsable.
// Lleva tres parámetros: el id de la persona tres veces.
const PENDIENTE_DE_USUARIO = `${CONDICION_PENDIENTE}
  AND (a.responsable_id = ?
       OR (a.responsable_id IS NULL
           AND (p.responsable_id = ? OR ${ES_RESPONSABLE_DE_ETAPA})))`;

// Mismo orden que Mis tareas: vencidas, en curso, urgentes, altas y el resto; dentro de
// cada grupo, la que vence primero (sin fecha al final).
const ORDEN_PENDIENTES = `(a.fecha_fin < ${HOY}) DESC, a.estado = 'en_curso' DESC,
  CASE a.prioridad WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END,
  a.fecha_fin IS NULL, a.fecha_fin, a.id`;

// Sin `limite` devuelve todas (el tablero general cuenta sobre todas).
async function listarPendientesDeUsuario(
  pool,
  usuarioId,
  { periodo = "todas", limite = null, offset = 0 } = {}
) {
  const enPeriodo = condicionPeriodo("a", periodo);
  const [filas] = await pool.query(
    `SELECT a.id, a.proyecto_id, a.fase, a.categoria, a.descripcion, a.estado, a.prioridad, a.fecha_inicio,
            a.fecha_fin, a.responsable_id, p.codigo_pry, p.nombre_proyecto
       FROM proyecto_actividades a
       JOIN proyectos p ON p.id = a.proyecto_id
      WHERE ${PENDIENTE_DE_USUARIO} ${enPeriodo ? `AND ${enPeriodo}` : ""}
      ORDER BY ${ORDEN_PENDIENTES}
      ${limite ? "LIMIT ? OFFSET ?" : ""}`,
    [usuarioId, usuarioId, usuarioId, ...(limite ? [limite, offset] : [])]
  );
  return filas;
}

// Conteos exactos de las pendientes de la persona, sin importar la página:
// `total` (las del periodo) y, sobre todas, vencidas y por vencer en diasAviso días.
async function contarPendientesDeUsuario(pool, usuarioId, { periodo = "todas", diasAviso }) {
  const enPeriodo = condicionPeriodo("a", periodo) || "TRUE";
  const [[fila]] = await pool.query(
    `SELECT COUNT(*) AS todas,
            COALESCE(SUM(${enPeriodo}), 0) AS total,
            COALESCE(SUM(a.fecha_fin < ${HOY}), 0) AS vencidas,
            COALESCE(SUM(a.fecha_fin BETWEEN ${HOY} AND ${HOY} + INTERVAL ? DAY), 0) AS por_vencer
       FROM proyecto_actividades a
       JOIN proyectos p ON p.id = a.proyecto_id
      WHERE ${PENDIENTE_DE_USUARIO}`,
    [diasAviso, usuarioId, usuarioId, usuarioId]
  );
  return {
    todas: Number(fila.todas),
    total: Number(fila.total),
    vencidas: Number(fila.vencidas),
    por_vencer: Number(fila.por_vencer),
  };
}

// Pendientes que vencen entre hace diasVencida días y dentro de diasAviso
// días, una fila por actividad y destinatario: su responsable o, si no
// tiene, el del proyecto y los responsables de su etapa.
async function listarParaAviso(pool, { diasAviso, diasVencida, usuarioId }) {
  const enVentana = `${CONDICION_PENDIENTE}
    AND a.fecha_fin BETWEEN ${HOY} - INTERVAL ? DAY AND ${HOY} + INTERVAL ? DAY`;
  const columnas = `a.id, a.proyecto_id, a.descripcion, a.fecha_fin, p.codigo_pry,
    DATEDIFF(a.fecha_fin, ${HOY}) AS dias_restantes`;
  const parametros = [diasVencida, diasAviso, diasVencida, diasAviso];
  if (usuarioId) parametros.push(usuarioId);
  const [filas] = await pool.query(
    `SELECT * FROM (
       SELECT ${columnas}, COALESCE(a.responsable_id, p.responsable_id) AS destinatario_id
         FROM proyecto_actividades a
         JOIN proyectos p ON p.id = a.proyecto_id
        WHERE ${enVentana}
       UNION
       SELECT ${columnas}, r.usuario_id AS destinatario_id
         FROM proyecto_actividades a
         -- Primero las actividades de la ventana y luego el responsable de su etapa: desde la
         -- Fase 5 cada proyecto activo tiene uno, y empezar por ellos lee todas las actividades
         -- de cada proyecto (90 ms en vez de 12 con 461 proyectos en erp_eval).
         STRAIGHT_JOIN proyectos p ON p.id = a.proyecto_id
         STRAIGHT_JOIN proyecto_fase_responsables r
           ON r.proyecto_id = a.proyecto_id AND r.fase = a.fase AND r.deleted_at IS NULL
        WHERE ${enVentana} AND a.responsable_id IS NULL
     ) avisos
     WHERE destinatario_id IS NOT NULL ${usuarioId ? "AND destinatario_id = ?" : ""}
     ORDER BY fecha_fin, id, destinatario_id`,
    parametros
  );
  return filas;
}

// { fase: cantidad } de actividades vigentes sin completar (pendientes o en
// curso) de un proyecto.
async function contarSinCompletarPorFase(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT fase, COUNT(*) AS n FROM proyecto_actividades
      WHERE proyecto_id = ? AND deleted_at IS NULL AND estado <> 'completada'
      GROUP BY fase`,
    [proyectoId]
  );
  return Object.fromEntries(filas.map((f) => [f.fase, Number(f.n)]));
}

// { fase: cantidad } de evidencias (archivos adjuntos vigentes) de las
// actividades de un proyecto.
async function contarEvidenciasPorFase(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT a.fase, COUNT(*) AS n
       FROM archivos_adjuntos aa
       JOIN proyecto_actividades a ON a.id = aa.registro_id
      WHERE aa.tabla = 'proyecto_actividades' AND aa.deleted_at IS NULL
        AND a.proyecto_id = ? AND a.deleted_at IS NULL
      GROUP BY a.fase`,
    [proyectoId]
  );
  return Object.fromEntries(filas.map((f) => [f.fase, Number(f.n)]));
}

// Evidencias (archivos adjuntos vigentes) de una actividad.
async function contarEvidencias(pool, actividadId) {
  const [[fila]] = await pool.query(
    `SELECT COUNT(*) AS n FROM archivos_adjuntos
      WHERE tabla = 'proyecto_actividades' AND registro_id = ? AND deleted_at IS NULL`,
    [actividadId]
  );
  return Number(fila.n);
}

// Responsables de una etapa del proyecto, activos, con su cargo (para ver quién tiene un permiso).
async function listarResponsablesDeEtapa(pool, proyectoId, fase) {
  const [filas] = await pool.query(
    `SELECT u.id, u.rol, u.cargo, u.activo FROM proyecto_fase_responsables r
       JOIN usuarios u ON u.id = r.usuario_id AND u.deleted_at IS NULL AND u.activo = 1
      WHERE r.proyecto_id = ? AND r.fase = ? AND r.deleted_at IS NULL`,
    [proyectoId, fase]
  );
  return filas;
}

// Responsables de las actividades de una fase (personas vinculadas a la fase).
async function listarResponsablesDeFase(pool, proyectoId, fase) {
  const [filas] = await pool.query(
    `SELECT DISTINCT responsable_id FROM proyecto_actividades
      WHERE proyecto_id = ? AND fase = ? AND deleted_at IS NULL AND responsable_id IS NOT NULL`,
    [proyectoId, fase]
  );
  return filas.map((f) => f.responsable_id);
}

module.exports = {
  contarSinCompletarPorFase,
  contarEvidenciasPorFase,
  contarEvidencias,
  listarResponsablesDeEtapa,
  listarResponsablesDeFase,
  listarPendientesDeUsuario,
  contarPendientesDeUsuario,
  listarParaAviso,
  crear,
  crearMuchas,
  obtenerPorId,
  listarPorProyecto,
  contarPlantillaPorProyectoYFase,
  siguienteOrden,
  actualizar,
  actualizarSiEstado,
  softDelete,
};
