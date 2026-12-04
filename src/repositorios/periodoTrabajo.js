const { HOY_COLOMBIA_SQL: HOY } = require("../dominio/fechaColombia");

// Filtro por periodo (PERIODOS_TRABAJO de src/dominio/trabajo.js) de las tareas y de
// las actividades pendientes: una sola regla para las dos tablas.

// Fin de la ventana de cada periodo (hoy, domingo de esta semana, fin de mes).
const LIMITE_PERIODO = {
  hoy: HOY,
  semana: `${HOY} + INTERVAL (6 - WEEKDAY(${HOY})) DAY`,
  mes: `LAST_DAY(${HOY})`,
};

// Condición SQL del periodo sobre la tabla con alias `t` (tareas o actividades),
// o null si no filtra ("todas"). Hoy, semana y mes incluyen también lo vencido, lo
// que está en curso y lo que no tiene fechas, para no olvidarlo.
function condicionPeriodo(t, periodo) {
  if (periodo === "vencidas") return `(${t}.estado <> 'completada' AND ${t}.fecha_fin < ${HOY})`;
  if (!LIMITE_PERIODO[periodo]) return null;
  return `((${t}.fecha_inicio IS NULL AND ${t}.fecha_fin IS NULL)
      OR (${t}.estado <> 'completada' AND ${t}.fecha_fin < ${HOY})
      OR ${t}.estado = 'en_curso'
      OR (COALESCE(${t}.fecha_inicio, ${t}.fecha_fin) <= ${LIMITE_PERIODO[periodo]}
          AND COALESCE(${t}.fecha_fin, ${t}.fecha_inicio) >= ${HOY}))`;
}

module.exports = { condicionPeriodo };
