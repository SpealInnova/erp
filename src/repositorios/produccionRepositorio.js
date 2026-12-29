// Consultas del módulo de producción (Fase 8a): las tareas del operario y el tablero de
// Producción. Al operario solo se le entregan datos de su tarea: el proyecto (código y nombre),
// la etapa y el equipo; nunca el cliente ni valores.
const { HOY_COLOMBIA_SQL: HOY } = require("../dominio/fechaColombia");
const { condicionPeriodo } = require("./periodoTrabajo");

// Las finalizadas se siguen viendo una semana.
const VISIBLE = `a.deleted_at IS NULL AND p.deleted_at IS NULL AND p.estado <> 'cancelado'
  AND (a.estado <> 'completada' OR a.completada_en >= NOW() - INTERVAL 7 DAY)`;

const COLUMNAS_TAREA = `a.id, a.proyecto_id, a.fase, a.categoria, a.descripcion, a.estado,
  a.prioridad, a.es_critica, a.tiempo_estimado_min, a.equipo_id, a.responsable_id,
  DATE_FORMAT(a.fecha_inicio, '%Y-%m-%d') AS fecha_inicio,
  DATE_FORMAT(a.fecha_fin, '%Y-%m-%d') AS fecha_fin,
  a.iniciada_en, a.completada_en, a.causa_retraso,
  p.codigo_pry, p.nombre_proyecto,
  q.numero_serie AS equipo_serial, q.modelo AS equipo_modelo,
  (a.estado <> 'completada' AND a.fecha_fin < ${HOY}) AS vencida,
  (SELECT pt.inicio FROM actividad_periodos_trabajo pt
    WHERE pt.actividad_id = a.id AND pt.fin IS NULL ORDER BY pt.id DESC LIMIT 1) AS trabajando_desde,
  (SELECT COUNT(*) FROM archivos_adjuntos aa
    WHERE aa.tabla = 'proyecto_actividades' AND aa.registro_id = a.id
      AND aa.deleted_at IS NULL) AS evidencias,
  (SELECT COUNT(*) FROM actividad_novedades n
    WHERE n.actividad_id = a.id AND n.atendida_en IS NULL) AS novedades_abiertas`;

const DESDE_TAREA = `FROM proyecto_actividades a
  JOIN proyectos p ON p.id = a.proyecto_id
  LEFT JOIN equipos q ON q.id = a.equipo_id AND q.deleted_at IS NULL`;

// En curso primero, luego vencidas, urgentes, altas y el resto; dentro de cada grupo, la que
// vence primero. Las finalizadas al final.
const ORDEN = `a.estado IN ('completada', 'por_aprobar'), a.estado = 'en_curso' DESC,
  (a.fecha_fin < ${HOY}) DESC,
  CASE a.prioridad WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 ELSE 2 END,
  a.fecha_fin IS NULL, a.fecha_fin, a.id`;

const normalizar = (fila) =>
  fila && {
    ...fila,
    es_critica: Boolean(fila.es_critica),
    vencida: Boolean(fila.vencida),
    evidencias: Number(fila.evidencias),
    novedades_abiertas: Number(fila.novedades_abiertas),
  };

// periodo: hoy | semana | todas (mismo filtro que Mis tareas).
async function listarTareasDeOperario(pool, usuarioId, { periodo = "todas" } = {}) {
  const enPeriodo = condicionPeriodo("a", periodo);
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_TAREA} ${DESDE_TAREA}
      WHERE a.responsable_id = ? AND ${VISIBLE} ${enPeriodo ? `AND ${enPeriodo}` : ""}
      ORDER BY ${ORDEN}`,
    [usuarioId]
  );
  return filas.map(normalizar);
}

// Una tarea con sus instrucciones (solo si es del operario; si no, null).
async function obtenerTareaDeOperario(pool, actividadId, usuarioId) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_TAREA}, a.instrucciones ${DESDE_TAREA}
      WHERE a.id = ? AND a.responsable_id = ? AND a.deleted_at IS NULL AND p.deleted_at IS NULL`,
    [actividadId, usuarioId]
  );
  return normalizar(filas[0]) || null;
}

// La actividad bloqueada (FOR UPDATE) para iniciar, pausar o finalizar sin cruzarse.
async function bloquearActividad(conexion, actividadId) {
  const [filas] = await conexion.query(
    "SELECT * FROM proyecto_actividades WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
    [actividadId]
  );
  return filas[0] || null;
}

// Tablero: las actividades abiertas (no finalizadas) de los operarios dados, con lo necesario
// para contarlas (en curso, en pausa, pendientes, vencidas y por aprobar).
async function listarAbiertasDeResponsables(pool, usuarioIds) {
  if (!usuarioIds.length) return [];
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_TAREA} ${DESDE_TAREA}
      WHERE a.responsable_id IN (?) AND a.deleted_at IS NULL AND p.deleted_at IS NULL
        AND p.estado NOT IN ('cerrado', 'cancelado') AND a.estado <> 'completada'
      ORDER BY ${ORDEN}`,
    [usuarioIds]
  );
  return filas.map(normalizar);
}

// "Por asignar": actividades de la etapa actual de los proyectos activos que no tienen
// responsable. etapas: solo esas fases (las de producción, si se pide).
async function listarPorAsignar(pool, { fases = null, limite = 200 } = {}) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_TAREA} ${DESDE_TAREA}
      WHERE a.responsable_id IS NULL AND a.deleted_at IS NULL AND a.estado = 'pendiente'
        AND a.fase = p.estado AND p.deleted_at IS NULL
        AND p.estado NOT IN ('cerrado', 'cancelado')
        ${fases ? "AND a.fase IN (?)" : ""}
      ORDER BY p.codigo_pry, a.orden, a.id
      LIMIT ?`,
    fases ? [fases, limite] : [limite]
  );
  return filas.map(normalizar);
}

module.exports = {
  listarTareasDeOperario,
  obtenerTareaDeOperario,
  bloquearActividad,
  listarAbiertasDeResponsables,
  listarPorAsignar,
};
