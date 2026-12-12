// Cambio de diseño aprobado por la API (Fase 6c), para el escenario de evaluación y los datos
// ficticios: se crea pendiente, se llena su evaluación de impacto (FO-ID-001, hoja Cambios) y
// se aprueba. Aprobar un cambio exige esa evaluación completa (src/dominio/impactoCambio.js).
//
// Quien la llama aprueba su propio cambio: tiene que ser el Gerente General o el rol admin
// (exigirOtroAprobador en src/servicios/autorizacion.js).

const { PREGUNTAS } = require("../../src/dominio/impactoCambio");

// afecta: claves de las preguntas que el cambio afecta ("sí"); las demás quedan en "no".
async function crearCambioAprobado(api, exp, datos, { afecta = [], documentos = "Ninguno" } = {}) {
  const ruta = `${exp}/cambios-diseno`;
  const cambio = (
    await api.post(ruta, { ...datos, estado: "pendiente" }, "Cambio de diseño: registrar")
  ).principal;
  await api.put(
    `${ruta}/${cambio.id}/impacto`,
    {
      respuestas: PREGUNTAS.map((p) => ({
        pregunta: p.clave,
        respuesta: afecta.includes(p.clave) ? "si" : "no",
        observaciones: afecta.includes(p.clave) ? "Revisado con Diseño y Calidad" : null,
      })),
      documentos_afectados: documentos,
      requiere_verificacion: afecta.length ? "si" : "no",
      requiere_validacion: "no",
      // Fase 6e: aprobar exige la justificación técnica.
      justificacion_tecnica: afecta.length
        ? "El cambio corrige lo encontrado sin alterar la pureza, la presión ni el caudal"
        : "Cambio de forma, sin efecto en el desempeño del equipo",
    },
    "Cambio de diseño: evaluación de impacto"
  );
  return (
    await api.put(`${ruta}/${cambio.id}`, { estado: "aprobado" }, "Cambio de diseño aprobado")
  ).principal;
}

module.exports = { crearCambioAprobado };
