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
  DATE_FORMAT(a.suspendida_hasta, '%Y-%m-%d') AS suspendida_hasta, a.suspension_motivo,
  (a.suspendida_hasta IS NOT NULL AND a.suspendida_hasta > ${HOY}) AS suspendida,
  p.codigo_pry, p.nombre_proyecto,
  q.numero_serie AS equipo_serial, q.modelo AS equipo_modelo,
  (a.estado <> 'completada' AND a.fecha_fin < ${HOY}
    AND NOT (a.suspendida_hasta IS NOT NULL AND a.suspendida_hasta > ${HOY})) AS vencida,
  (SELECT pt.inicio FROM actividad_periodos_trabajo pt
    WHERE pt.actividad_id = a.id AND pt.fin IS NULL ORDER BY pt.id DESC LIMIT 1) AS trabajando_desde,
  (SELECT COUNT(*) FROM archivos_adjuntos aa
    WHERE aa.tabla = 'proyecto_actividades' AND aa.registro_id = a.id
      AND aa.deleted_at IS NULL) AS evidencias,
  (SELECT COUNT(*) FROM actividad_novedades n
    WHERE n.actividad_id = a.id AND n.atendida_en IS NULL) AS novedades_abiertas,
  (SELECT COUNT(*) FROM actividad_novedades n
    WHERE n.actividad_id = a.id AND n.atendida_en IS NULL AND n.detiene = 1) AS novedades_detienen`;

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
    suspendida: Boolean(fila.suspendida),
    evidencias: Number(fila.evidencias),
    novedades_abiertas: Number(fila.novedades_abiertas),
    novedades_detienen: Number(fila.novedades_detienen),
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

// --- Indicadores del panel de cumplimiento (Fase 8a-2) ---

// Lo que finalizaron (completada o por aprobar) los operarios desde `desde`.
async function listarFinalizadasDesde(pool, usuarioIds, desde) {
  if (!usuarioIds.length) return [];
  const [filas] = await pool.query(
    `SELECT a.id, a.responsable_id, a.estado, a.completada_en, a.tiempo_estimado_min,
            DATE_FORMAT(a.fecha_fin, '%Y-%m-%d') AS fecha_fin
       FROM proyecto_actividades a JOIN proyectos p ON p.id = a.proyecto_id
      WHERE a.responsable_id IN (?) AND a.deleted_at IS NULL AND p.deleted_at IS NULL
        AND a.estado IN ('completada', 'por_aprobar') AND a.completada_en >= ?`,
    [usuarioIds, desde]
  );
  return filas;
}

// Las tareas de los operarios que vencían en el periodo (fecha de fin desde `desdeDia`, como
// 'AAAA-MM-DD', hasta ayer; las de hoy solo si ya se finalizaron: aún no vencen), con su
// estado: el cumplimiento del plan.
async function listarProgramadas(pool, usuarioIds, desdeDia) {
  if (!usuarioIds.length) return [];
  const [filas] = await pool.query(
    `SELECT a.id, a.responsable_id, a.estado, DATE_FORMAT(a.fecha_fin, '%Y-%m-%d') AS fecha_fin
       FROM proyecto_actividades a JOIN proyectos p ON p.id = a.proyecto_id
      WHERE a.responsable_id IN (?) AND a.deleted_at IS NULL AND p.deleted_at IS NULL
        AND p.estado <> 'cancelado' AND a.fecha_fin >= ?
        AND (a.fecha_fin < ${HOY}
             OR (a.fecha_fin = ${HOY} AND a.estado IN ('completada', 'por_aprobar')))`,
    [usuarioIds, desdeDia]
  );
  return filas;
}

// Novedades que detuvieron una tarea y que tocan el periodo: reanudada_en es el siguiente
// "Iniciar" de esa tarea (o cuando se finalizó); NULL si sigue detenida. usuarioIds null: de
// todos los operarios (Tiempos y KPI).
async function listarDetencionesDesde(pool, usuarioIds, desde) {
  if (usuarioIds && !usuarioIds.length) return [];
  const [filas] = await pool.query(
    `SELECT * FROM (
       SELECT n.id, n.usuario_id, n.actividad_id, n.tipo, n.registrada_en,
              COALESCE(
                (SELECT MIN(pt.inicio) FROM actividad_periodos_trabajo pt
                  WHERE pt.actividad_id = n.actividad_id AND pt.inicio >= n.registrada_en),
                IF(a.estado IN ('completada', 'por_aprobar'), a.completada_en, NULL)
              ) AS reanudada_en
         FROM actividad_novedades n
         JOIN proyecto_actividades a ON a.id = n.actividad_id AND a.deleted_at IS NULL
        WHERE n.detiene = 1 ${usuarioIds ? "AND n.usuario_id IN (?)" : ""}
     ) d
     WHERE d.reanudada_en IS NULL OR d.reanudada_en >= ?`,
    usuarioIds ? [usuarioIds, desde] : [desde]
  );
  return filas;
}

// Críticas devueltas (de por aprobar a en curso) desde `desde`, por responsable: reprocesos.
async function contarDevolucionesDesde(pool, usuarioIds, desde) {
  if (!usuarioIds.length) return {};
  const [filas] = await pool.query(
    `SELECT a.responsable_id, COUNT(*) AS n
       FROM transiciones_estado t
       JOIN proyecto_actividades a ON a.id = t.registro_id
      WHERE t.entidad = 'actividad' AND t.estado_anterior = 'por_aprobar'
        AND t.estado_nuevo = 'en_curso' AND t.created_at >= ? AND a.responsable_id IN (?)
      GROUP BY a.responsable_id`,
    [desde, usuarioIds]
  );
  return Object.fromEntries(filas.map((f) => [f.responsable_id, Number(f.n)]));
}

// Último registro que llegó del celular de cada operario: periodo, novedad o foto.
async function ultimoRegistroPorUsuario(pool, usuarioIds) {
  if (!usuarioIds.length) return {};
  const [filas] = await pool.query(
    `SELECT usuario_id, MAX(momento) AS ultimo FROM (
       SELECT usuario_id, COALESCE(cerrado_en, recibido_en) AS momento
         FROM actividad_periodos_trabajo WHERE usuario_id IN (?)
       UNION ALL
       SELECT usuario_id, recibida_en FROM actividad_novedades WHERE usuario_id IN (?)
       UNION ALL
       SELECT subido_por, created_at FROM archivos_adjuntos
        WHERE subido_por IN (?) AND tabla = 'proyecto_actividades'
     ) r GROUP BY usuario_id`,
    [usuarioIds, usuarioIds, usuarioIds]
  );
  return Object.fromEntries(filas.map((f) => [f.usuario_id, f.ultimo]));
}

// Miniaturas de las fotos de unas tareas (las últimas de cada una): id, actividad y nombre.
async function listarFotosDeTareas(pool, actividadIds, { porTarea = 4 } = {}) {
  if (!actividadIds.length) return [];
  const [filas] = await pool.query(
    `SELECT id, registro_id AS actividad_id, nombre_archivo, mime_type, created_at
       FROM archivos_adjuntos
      WHERE tabla = 'proyecto_actividades' AND registro_id IN (?) AND deleted_at IS NULL
        AND mime_type LIKE 'image/%'
      ORDER BY created_at DESC, id DESC`,
    [actividadIds]
  );
  const cuenta = {};
  return filas.filter((f) => {
    cuenta[f.actividad_id] = (cuenta[f.actividad_id] || 0) + 1;
    return cuenta[f.actividad_id] <= porTarea;
  });
}

// Fabricación de un equipo (ficha del serial, ISO 13485 7.5.1): las tareas ligadas a él, con
// su responsable y sus evidencias.
async function listarFabricacionDeEquipo(pool, equipoId) {
  const [filas] = await pool.query(
    `SELECT a.id, a.proyecto_id, a.fase, a.descripcion, a.estado, a.tiempo_estimado_min,
            DATE_FORMAT(a.fecha_inicio, '%Y-%m-%d') AS fecha_inicio,
            DATE_FORMAT(a.fecha_fin, '%Y-%m-%d') AS fecha_fin,
            a.iniciada_en, a.completada_en, a.responsable_id, u.nombre AS responsable_nombre,
            p.codigo_pry,
            (SELECT COUNT(*) FROM archivos_adjuntos aa
              WHERE aa.tabla = 'proyecto_actividades' AND aa.registro_id = a.id
                AND aa.deleted_at IS NULL) AS evidencias
       FROM proyecto_actividades a
       JOIN proyectos p ON p.id = a.proyecto_id
       LEFT JOIN usuarios u ON u.id = a.responsable_id
      WHERE a.equipo_id = ? AND a.deleted_at IS NULL AND p.deleted_at IS NULL
      ORDER BY a.fecha_inicio IS NULL, a.fecha_inicio, a.id`,
    [equipoId]
  );
  return filas.map((f) => ({ ...f, evidencias: Number(f.evidencias) }));
}

// Tareas suspendidas que se retoman hoy (aviso del día, Fase 8a-3), con el proyecto.
async function listarQueSeRetomanHoy(pool) {
  const [filas] = await pool.query(
    `SELECT a.id, a.proyecto_id, a.descripcion, a.responsable_id, a.suspendida_por,
            p.codigo_pry
       FROM proyecto_actividades a JOIN proyectos p ON p.id = a.proyecto_id
      WHERE a.suspendida_hasta = ${HOY} AND a.deleted_at IS NULL AND p.deleted_at IS NULL
        AND a.estado NOT IN ('completada', 'por_aprobar') AND a.responsable_id IS NOT NULL`
  );
  return filas;
}

module.exports = {
  listarQueSeRetomanHoy,
  listarTareasDeOperario,
  obtenerTareaDeOperario,
  bloquearActividad,
  listarAbiertasDeResponsables,
  listarPorAsignar,
  listarFinalizadasDesde,
  listarProgramadas,
  listarDetencionesDesde,
  contarDevolucionesDesde,
  ultimoRegistroPorUsuario,
  listarFotosDeTareas,
  listarFabricacionDeEquipo,
};
