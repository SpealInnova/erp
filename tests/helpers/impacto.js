// Evaluación de impacto de un cambio de diseño (Fase 6c; justificación técnica desde la 6e):
// aprobar un cambio la exige completa.
const { PREGUNTAS } = require("../../src/dominio/impactoCambio");

// Cuerpo de PUT /expedientes-diseno/:id/cambios-diseno/:cambioId/impacto con todo respondido.
function impactoCompleto(extra = {}) {
  return {
    respuestas: PREGUNTAS.map((p) => ({ pregunta: p.clave, respuesta: "no" })),
    documentos_afectados: "Ninguno",
    requiere_verificacion: "no",
    requiere_validacion: "no",
    justificacion_tecnica: "Cambio menor, sin efecto en el desempeño del equipo",
    ...extra,
  };
}

// Borra las respuestas de los cambios de esos expedientes (antes de borrar los cambios).
async function borrarImpacto(pool, expedienteIds) {
  const ids = [].concat(expedienteIds);
  if (!ids.length) return;
  await pool.query(
    `DELETE i FROM cambios_diseno_impacto i JOIN cambios_diseno c ON c.id = i.cambio_id
      WHERE c.expediente_id IN (?)`,
    [ids]
  );
}

module.exports = { impactoCompleto, borrarImpacto };
