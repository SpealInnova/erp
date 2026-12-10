// Gestión de riesgos del expediente (Fase 6a): el plan FO-ID-009 (uno por expediente), los
// criterios del FO-ID-010 que se marcan a mano y el resultado de la lista, que va en el
// expediente.

const CAMPOS_PLAN = [
  "uso_previsto",
  "mal_uso_previsible",
  "responsable_id",
  "fecha_elaboracion",
  "equipo_participante",
  "etapas_cubiertas",
  "metodo_analisis",
  "metodo_otro",
  "criterios_aceptabilidad",
  "criterio_residual_global",
  "fuentes_posproduccion",
  "registros_requeridos",
];

async function obtenerPlan(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT pl.*, DATE_FORMAT(pl.fecha_elaboracion, '%Y-%m-%d') AS fecha_elaboracion,
            r.nombre AS responsable_nombre, a.nombre AS aprobado_por_nombre
       FROM planes_gestion_riesgos pl
       LEFT JOIN usuarios r ON r.id = pl.responsable_id
       LEFT JOIN usuarios a ON a.id = pl.aprobado_por
      WHERE pl.expediente_id = ? AND pl.deleted_at IS NULL`,
    [expedienteId]
  );
  return filas[0] || null;
}

async function crearPlan(pool, expedienteId, datos, usuarioId) {
  const campos = CAMPOS_PLAN.filter((c) => c in datos);
  await pool.query(
    `INSERT INTO planes_gestion_riesgos
       (expediente_id, ${[...campos, "created_by", "updated_by"].join(", ")})
     VALUES (?, ${[...campos, "created_by", "updated_by"].map(() => "?").join(", ")})`,
    [expedienteId, ...campos.map((c) => datos[c]), usuarioId, usuarioId]
  );
}

// Editar el plan borra su aprobación: hay que volver a aprobarlo.
async function actualizarPlan(pool, planId, datos, usuarioId) {
  const campos = CAMPOS_PLAN.filter((c) => c in datos);
  const asignaciones = [...campos.map((c) => `${c} = ?`), "updated_by = ?"];
  await pool.query(
    `UPDATE planes_gestion_riesgos
        SET ${asignaciones.join(", ")}, aprobado_por = NULL, aprobado_en = NULL
      WHERE id = ?`,
    [...campos.map((c) => datos[c]), usuarioId, planId]
  );
}

async function aprobarPlan(pool, planId, usuarioId) {
  await pool.query(
    "UPDATE planes_gestion_riesgos SET aprobado_por = ?, aprobado_en = NOW() WHERE id = ?",
    [usuarioId, planId]
  );
}

async function listarCriterios(pool, expedienteId) {
  const [filas] = await pool.query(
    `SELECT id, expediente_id, criterio, cumple, evidencia
       FROM preliberacion_criterios
      WHERE expediente_id = ? AND deleted_at IS NULL
      ORDER BY id`,
    [expedienteId]
  );
  return filas;
}

// Una fila por criterio (UNIQUE expediente_id, criterio): se crea o se actualiza.
async function guardarCriterio(pool, expedienteId, criterio, { cumple, evidencia }, usuarioId) {
  await pool.query(
    `INSERT INTO preliberacion_criterios
       (expediente_id, criterio, cumple, evidencia, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE cumple = VALUES(cumple), evidencia = VALUES(evidencia),
       updated_by = VALUES(updated_by), deleted_at = NULL`,
    [expedienteId, criterio, cumple, evidencia, usuarioId, usuarioId]
  );
  const [filas] = await pool.query(
    `SELECT id, expediente_id, criterio, cumple, evidencia FROM preliberacion_criterios
      WHERE expediente_id = ? AND criterio = ?`,
    [expedienteId, criterio]
  );
  return filas[0];
}

// resultado null lo borra (con quién y cuándo).
async function fijarResultado(pool, expedienteId, resultado, usuarioId) {
  await pool.query(
    `UPDATE expedientes_diseno
        SET resultado_preliberacion = ?, preliberacion_por = ?,
            preliberacion_en = IF(? IS NULL, NULL, NOW())
      WHERE id = ?`,
    [resultado, resultado ? usuarioId : null, resultado, expedienteId]
  );
}

async function nombreDe(pool, usuarioId) {
  if (!usuarioId) return null;
  const [filas] = await pool.query("SELECT nombre FROM usuarios WHERE id = ?", [usuarioId]);
  return filas[0] ? filas[0].nombre : null;
}

module.exports = {
  CAMPOS_PLAN,
  obtenerPlan,
  crearPlan,
  actualizarPlan,
  aprobarPlan,
  listarCriterios,
  guardarCriterio,
  fijarResultado,
  nombreDe,
};
