// Consultas de "Tiempos y KPI": cuánto tarda cada fase, actividad y tarea
// frente a lo planeado. `desde` (Date o null) limita lo finalizado al periodo;
// lo abierto siempre se incluye (es lo que está pasando ahora).

const SIN_LIMITE = new Date("1000-01-01T00:00:00");

// Cambios de fase de los proyectos vigentes, en orden.
async function transicionesDeProyectos(pool) {
  const [filas] = await pool.query(
    `SELECT t.registro_id AS proyecto_id, t.estado_nuevo, t.created_at,
            p.codigo_pry, p.nombre_proyecto, p.estado AS estado_proyecto
       FROM transiciones_estado t
       JOIN proyectos p ON p.id = t.registro_id AND p.deleted_at IS NULL
      WHERE t.entidad = 'proyecto'
      ORDER BY t.registro_id, t.created_at, t.id`
  );
  return filas;
}

// Plan de cada fase de cada proyecto: de la primera fecha de inicio a la
// última fecha de fin de sus actividades.
async function planPorFase(pool) {
  const [filas] = await pool.query(
    `SELECT proyecto_id, fase, MIN(fecha_inicio) AS plan_inicio, MAX(fecha_fin) AS plan_fin
       FROM proyecto_actividades
      WHERE deleted_at IS NULL AND fecha_inicio IS NOT NULL AND fecha_fin IS NOT NULL
      GROUP BY proyecto_id, fase`
  );
  return filas;
}

// Actividades finalizadas en el periodo y abiertas de proyectos vigentes.
async function actividades(pool, desde) {
  const [filas] = await pool.query(
    `SELECT a.id, a.proyecto_id, a.fase, a.categoria, a.descripcion, a.estado,
            a.fecha_inicio, a.fecha_fin, a.iniciada_en, a.completada_en, a.causa_retraso,
            p.codigo_pry
       FROM proyecto_actividades a
       JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL
      WHERE a.deleted_at IS NULL
        AND ((a.estado = 'completada' AND a.completada_en >= ?)
             OR (a.estado <> 'completada' AND p.estado NOT IN ('cerrado', 'cancelado')))`,
    [desde || SIN_LIMITE]
  );
  return filas;
}

// Transiciones de esas mismas actividades, con el mismo filtro en un JOIN (antes iba un
// IN con miles de ids). Mismas columnas y orden que transicionesRepositorio.listarPorRegistros.
async function transicionesDeActividades(pool, desde) {
  const [filas] = await pool.query(
    `SELECT t.registro_id, t.estado_anterior, t.estado_nuevo, t.usuario_id, t.created_at
       FROM transiciones_estado t
       JOIN proyecto_actividades a ON a.id = t.registro_id AND a.deleted_at IS NULL
       JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL
      WHERE t.entidad = 'actividad'
        AND ((a.estado = 'completada' AND a.completada_en >= ?)
             OR (a.estado <> 'completada' AND p.estado NOT IN ('cerrado', 'cancelado')))
      ORDER BY t.registro_id, t.created_at, t.id`,
    [desde || SIN_LIMITE]
  );
  return filas;
}

// Tareas (fuera de proyectos) finalizadas en el periodo.
async function tareasFinalizadas(pool, desde) {
  const [filas] = await pool.query(
    `SELECT id, fecha_inicio, fecha_fin, created_at, iniciada_en, completada_en
       FROM tareas
      WHERE deleted_at IS NULL AND estado = 'completada' AND completada_en >= ?`,
    [desde || SIN_LIMITE]
  );
  return filas;
}

// Transiciones de esas tareas (mismo filtro, en un JOIN).
async function transicionesDeTareas(pool, desde) {
  const [filas] = await pool.query(
    `SELECT t.registro_id, t.estado_anterior, t.estado_nuevo, t.usuario_id, t.created_at
       FROM transiciones_estado t
       JOIN tareas ta ON ta.id = t.registro_id
      WHERE t.entidad = 'tarea'
        AND ta.deleted_at IS NULL AND ta.estado = 'completada' AND ta.completada_en >= ?
      ORDER BY t.registro_id, t.created_at, t.id`,
    [desde || SIN_LIMITE]
  );
  return filas;
}

// Fase 8a-2: mano de obra por etapa de las mismas actividades (finalizadas en el periodo o
// abiertas de proyectos activos) que tienen periodos de trabajo: minutos estimados y reales.
async function manoDeObraPorFase(pool, desde) {
  const [filas] = await pool.query(
    `SELECT a.fase, COUNT(*) AS actividades,
            SUM(a.tiempo_estimado_min IS NOT NULL) AS con_estimado,
            COALESCE(SUM(a.tiempo_estimado_min), 0) AS minutos_estimados,
            COALESCE(SUM(r.minutos), 0) AS minutos_reales,
            COALESCE(SUM(IF(a.tiempo_estimado_min IS NULL, 0, r.minutos)), 0)
              AS minutos_reales_con_estimado
       FROM proyecto_actividades a
       JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL
       JOIN (SELECT actividad_id,
                    SUM(TIMESTAMPDIFF(MINUTE, inicio, COALESCE(fin, NOW()))) AS minutos
               FROM actividad_periodos_trabajo GROUP BY actividad_id) r
         ON r.actividad_id = a.id
      WHERE a.deleted_at IS NULL
        AND ((a.estado = 'completada' AND a.completada_en >= ?)
             OR (a.estado <> 'completada' AND p.estado NOT IN ('cerrado', 'cancelado')))
      GROUP BY a.fase`,
    [desde || SIN_LIMITE]
  );
  return filas.map((f) => ({
    fase: f.fase,
    actividades: Number(f.actividades),
    con_estimado: Number(f.con_estimado),
    minutos_estimados: Number(f.minutos_estimados),
    minutos_reales: Number(f.minutos_reales),
    minutos_reales_con_estimado: Number(f.minutos_reales_con_estimado),
  }));
}

module.exports = {
  manoDeObraPorFase,
  transicionesDeProyectos,
  planPorFase,
  actividades,
  transicionesDeActividades,
  tareasFinalizadas,
  transicionesDeTareas,
};
