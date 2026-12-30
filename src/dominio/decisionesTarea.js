// Atrasos y decisiones sobre la tarea de un operario (Fase 8a-3, decisiones del usuario del
// 2026-12-29). El operario reporta un atraso con la causa, la justificación escrita y la fecha de
// fin que propone; un supervisor de producción (o el responsable de la etapa) decide:
//   - aplazar: nueva fecha de fin, posterior a la actual y desde hoy;
//   - reasignar: a otra persona, con la fecha de fin desde hoy;
//   - suspender hasta una fecha: el regreso es posterior a hoy y la fecha de fin queda igual o
//     posterior al regreso; pide el motivo. Mientras dure no se trabaja ni cuenta vencida;
//   - rechazar (solo un atraso): pide la respuesta; la tarea no cambia.
// Aplazar, reasignar y suspender también se usan en cualquier tarea del panel, sin atraso; desde
// el panel, además, "reanudar" quita una suspensión antes de tiempo. Nunca se deja una tarea con
// fecha de fin anterior a hoy.
const { CAUSAS_RETRASO } = require("./actividadesCriticas");

const ACCIONES = {
  aplazar: "Aplazar",
  reasignar: "Reasignar",
  suspender: "Suspender hasta una fecha",
  rechazar: "Rechazar",
  reanudar: "Reanudar",
};

// Las que se deciden sobre un atraso y las que se aplican directo a una tarea del panel.
const ACCIONES_ATRASO = ["aplazar", "reasignar", "suspender", "rechazar"];
const ACCIONES_TAREA = ["aplazar", "reasignar", "suspender", "reanudar"];

// Estado en que queda el atraso según la decisión.
const ESTADO_ATRASO = {
  aplazar: "aplazada",
  reasignar: "reasignada",
  suspender: "suspendida",
  rechazar: "rechazado",
};

const ESTADOS_ATRASO = {
  reportado: "Por decidir",
  aplazada: "Aplazada",
  reasignada: "Reasignada",
  suspendida: "Suspendida",
  rechazado: "Rechazado",
};

const MIN_JUSTIFICACION = 20;

// 'AAAA-MM-DD' de una columna DATE, un Date (medianoche local de la columna) o un texto.
function dia(valor) {
  if (!valor) return null;
  if (valor instanceof Date) {
    const mes = String(valor.getMonth() + 1).padStart(2, "0");
    const d = String(valor.getDate()).padStart(2, "0");
    return `${valor.getFullYear()}-${mes}-${d}`;
  }
  return String(valor).slice(0, 10);
}

// Suspendida mientras hoy sea anterior a la fecha de regreso. hoy: 'AAAA-MM-DD'.
function estaSuspendida(actividad, hoy) {
  const regreso = dia(actividad && actividad.suspendida_hasta);
  return Boolean(regreso) && regreso > hoy;
}

function texto(valor) {
  return String(valor || "").trim();
}

// Lo que falta o no cuadra en el reporte de un atraso (lista vacía si está bien).
function problemasAtraso(datos, { actividad, hoy }) {
  const problemas = [];
  if (!CAUSAS_RETRASO[datos.causa]) problemas.push("Elige la causa del atraso.");
  if (texto(datos.justificacion).length < MIN_JUSTIFICACION) {
    problemas.push(`Explica el atraso con al menos ${MIN_JUSTIFICACION} caracteres.`);
  }
  const propuesta = dia(datos.fecha_fin_propuesta);
  const actual = dia(actividad.fecha_fin);
  if (!propuesta) problemas.push("Propón la nueva fecha de fin.");
  else if (propuesta < hoy) problemas.push("La fecha que propones no puede ser anterior a hoy.");
  else if (actual && propuesta <= actual) {
    problemas.push(
      `La fecha que propones debe ser posterior a la fecha de fin actual (${actual}).`
    );
  }
  return problemas;
}

// La fecha de fin con que queda la tarea: la nueva si viene; si no, la actual.
function fechaFinal(actividad, datos) {
  return dia(datos.fecha_fin) || dia(actividad.fecha_fin);
}

// Lo que falta o no cuadra en una decisión (lista vacía si está bien). conAtraso: se decide un
// atraso reportado (solo así se puede rechazar).
function problemasDecision(accion, { actividad, datos = {}, hoy, conAtraso = false }) {
  const permitidas = conAtraso ? ACCIONES_ATRASO : ACCIONES_TAREA;
  if (!permitidas.includes(accion)) return ["Elige qué hacer con la tarea."];
  const problemas = [];
  const nuevaFin = dia(datos.fecha_fin);
  if (accion === "aplazar") {
    const actual = dia(actividad.fecha_fin);
    if (!nuevaFin) problemas.push("Pon la nueva fecha de fin.");
    else if (nuevaFin < hoy) problemas.push("La nueva fecha de fin no puede ser anterior a hoy.");
    else if (actual && nuevaFin <= actual) {
      problemas.push(`La nueva fecha de fin debe ser posterior a la actual (${actual}).`);
    }
  }
  if (accion === "reasignar") {
    if (!datos.responsable_id) problemas.push("Elige a quién se reasigna la tarea.");
    else if (Number(datos.responsable_id) === Number(actividad.responsable_id)) {
      problemas.push("Elige a otra persona: la tarea ya es suya.");
    }
    const fin = fechaFinal(actividad, datos);
    if (fin && fin < hoy) problemas.push("Pon una fecha de fin desde hoy.");
  }
  if (accion === "suspender") {
    const regreso = dia(datos.suspendida_hasta);
    if (!regreso) problemas.push("Pon la fecha en que se retoma la tarea.");
    else if (regreso <= hoy) problemas.push("La fecha en que se retoma debe ser posterior a hoy.");
    if (!texto(datos.respuesta)) problemas.push("Escribe el motivo de la suspensión.");
    const fin = fechaFinal(actividad, datos);
    if (regreso && fin && fin < regreso) {
      problemas.push(
        `La fecha de fin debe ser igual o posterior a la fecha en que se retoma (${regreso}).`
      );
    }
  }
  if (accion === "rechazar" && !texto(datos.respuesta)) {
    problemas.push("Escribe la respuesta para el operario.");
  }
  return problemas;
}

// Las columnas de proyecto_actividades que cambia la decisión (rechazar no cambia nada).
function cambiosDeDecision(accion, { datos = {}, usuarioId, ahora = new Date() }) {
  const cambios = {};
  if (datos.fecha_fin && accion !== "rechazar" && accion !== "reanudar") {
    cambios.fecha_fin = dia(datos.fecha_fin);
  }
  if (accion === "reasignar") cambios.responsable_id = Number(datos.responsable_id);
  if (accion === "suspender") {
    Object.assign(cambios, {
      suspendida_hasta: dia(datos.suspendida_hasta),
      suspension_motivo: texto(datos.respuesta),
      suspendida_por: usuarioId,
      suspendida_en: ahora,
    });
  }
  if (accion === "reanudar") cambios.suspendida_hasta = null;
  return cambios;
}

module.exports = {
  ACCIONES,
  ACCIONES_ATRASO,
  ACCIONES_TAREA,
  ESTADO_ATRASO,
  ESTADOS_ATRASO,
  MIN_JUSTIFICACION,
  CAUSAS_ATRASO: CAUSAS_RETRASO,
  dia,
  estaSuspendida,
  problemasAtraso,
  problemasDecision,
  cambiosDeDecision,
};
