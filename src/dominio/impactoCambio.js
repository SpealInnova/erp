// Evaluación de impacto de los cambios de diseño (Fase 6c, decisiones del 2026-12-10): única
// fuente de las preguntas del FO-ID-001 (hoja Cambios), de qué exige aprobar un cambio y de
// cuándo se puede editar la evaluación.
//
// - Las preguntas son las del formato. La última del formato, "¿Requiere nueva validación?",
//   es el dato "Requiere validación" del cambio (no se pregunta dos veces).
// - Aprobar un cambio exige la evaluación completa: todas las preguntas respondidas, los
//   documentos afectados (puede ser "Ninguno") y si requiere verificación y validación. El
//   riesgo afectado es opcional.
// - Desde la Fase 6e (decisión del 2026-12-12) pide además la justificación técnica; las
//   observaciones (registro de la hoja Cambios) son opcionales.
// - Se edita mientras el cambio está pendiente, también en un expediente liberado. Un cambio
//   ya decidido o de un expediente rechazado no se toca.

const { ESTADOS } = require("./estadoExpedienteDiseno");

const PREGUNTAS = [
  { clave: "pureza", texto: "¿Afecta pureza de oxígeno?" },
  { clave: "presion", texto: "¿Afecta presión de trabajo?" },
  { clave: "caudal", texto: "¿Afecta caudal nominal?" },
  { clave: "seguridad", texto: "¿Afecta seguridad del usuario, paciente o técnico?" },
  { clave: "proceso_psa", texto: "¿Afecta el P&ID o configuración del proceso PSA?" },
  { clave: "electrico_control", texto: "¿Afecta el diagrama eléctrico o control Siemens LOGO?" },
  { clave: "componentes", texto: "¿Afecta componentes críticos o proveedores?" },
  { clave: "mantenimiento", texto: "¿Afecta mantenimiento o vida útil?" },
  { clave: "documentacion_cliente", texto: "¿Afecta documentación entregada al cliente?" },
  { clave: "regulatorio", texto: "¿Afecta requisitos regulatorios?" },
  { clave: "matriz_riesgos", texto: "¿Requiere actualizar matriz de riesgos?" },
];

const CLAVES = PREGUNTAS.map((p) => p.clave);
const RESPUESTAS = ["si", "no"];

// Los datos del cambio que pide la evaluación, con el texto con que se nombran si faltan.
const DATOS = [
  { campo: "documentos_afectados", texto: "documentos afectados (puede ser «Ninguno»)" },
  { campo: "requiere_verificacion", texto: "si requiere verificación" },
  { campo: "requiere_validacion", texto: "si requiere validación" },
  { campo: "justificacion_tecnica", texto: "la justificación técnica" },
];

const vacio = (v) => v === null || v === undefined || String(v).trim() === "";

/**
 * cambio: la fila de cambios_diseno (documentos_afectados, requiere_*, justificacion_tecnica).
 * respuestas: filas de cambios_diseno_impacto ({ pregunta, respuesta }).
 * Devuelve { completo, respondidas, total, faltan } (faltan: textos de lo que falta).
 */
function evaluar(cambio, respuestas = []) {
  const respondidas = new Set(
    respuestas
      .filter((r) => CLAVES.includes(r.pregunta) && RESPUESTAS.includes(r.respuesta))
      .map((r) => r.pregunta)
  ).size;
  const faltan = [];
  const sinResponder = CLAVES.length - respondidas;
  if (sinResponder === 1) faltan.push("responder 1 pregunta");
  if (sinResponder > 1) faltan.push(`responder ${sinResponder} preguntas`);
  for (const { campo, texto } of DATOS) {
    if (vacio(cambio[campo])) faltan.push(texto);
  }
  return { completo: faltan.length === 0, respondidas, total: CLAVES.length, faltan };
}

// Expedientes que admiten cambios (igual que src/servicios/cambiosDiseno.js).
const ADMITEN_CAMBIOS = [ESTADOS.PENDIENTE, ESTADOS.APROBADO, ESTADOS.APROBADO_CON_RESTRICCIONES];

// null si la evaluación se puede editar; si no, el motivo.
function motivoNoEditable(cambio, expediente) {
  if (cambio.estado !== "pendiente") {
    return "El cambio ya se decidió: su evaluación de impacto no cambia.";
  }
  if (!ADMITEN_CAMBIOS.includes(expediente.estado_liberacion)) {
    return "El expediente se rechazó: sus cambios no se evalúan.";
  }
  return null;
}

// Pasar a "aprobado" (desde otro estado o al crear) exige la evaluación completa.
function exigeEvaluacion(estadoAnterior, estadoNuevo) {
  return estadoNuevo === "aprobado" && estadoAnterior !== "aprobado";
}

module.exports = {
  PREGUNTAS,
  CLAVES,
  RESPUESTAS,
  evaluar,
  motivoNoEditable,
  exigeEvaluacion,
};
