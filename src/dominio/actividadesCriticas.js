// Actividades críticas y causas de retraso (Fase 7a, decisiones del 2026-12-15, a partir de la
// retroalimentación de Calidad, fila 3.4). Es la única fuente de estas reglas: la usan las
// actividades, la pantalla, el tablero de tiempos y la migración 120 (la prueba unitaria compara
// su lista con esta).
const { ESTADOS } = require("./estadoProyecto");
const { ESTADOS_TRABAJO } = require("./trabajo");
const { actividadConDocumento } = require("./requisitosDeFase");

// Estado de una actividad crítica que se pidió finalizar y espera la aprobación de otra persona.
// Solo lo pone el servidor: el cliente pide "completada".
const POR_APROBAR = "por_aprobar";

// Permiso de quien aprueba, devuelve y marca o desmarca actividades críticas.
const PERMISO_CRITICAS = "aprobar_actividad_critica";

// Lista inicial (propuesta por el ERP de las 177 de la plantilla; SPEAL entrega la definitiva).
// Nacen críticas al sembrar la fase. "Firmar acta de instalación" no está: se marca sola con el
// acta de entrega, que es su evidencia (dominio/requisitosDeFase.js).
const ACTIVIDADES_CRITICAS = [
  { fase: ESTADOS.PLANEACION, descripcion: "Validar información inicial del proyecto" },
  { fase: ESTADOS.PLANEACION, descripcion: "Definir entregables del proyecto" },
  { fase: ESTADOS.DISENO, descripcion: "Aprobar diseño final" },
  { fase: ESTADOS.DISENO, descripcion: "Liberar información para producción" },
  { fase: ESTADOS.COMPRAS, descripcion: "Inspeccionar materiales recibidos" },
  { fase: ESTADOS.COMPRAS, descripcion: "Reportar material no conforme" },
  { fase: ESTADOS.PRODUCCION, descripcion: "Entregar equipo a control de calidad" },
  { fase: ESTADOS.CALIDAD_FAT, descripcion: "Realizar prueba de presión" },
  { fase: ESTADOS.CALIDAD_FAT, descripcion: "Realizar prueba de caudal" },
  { fase: ESTADOS.CALIDAD_FAT, descripcion: "Realizar prueba de pureza" },
  { fase: ESTADOS.CALIDAD_FAT, descripcion: "Liberar equipo para despacho" },
  { fase: ESTADOS.LOGISTICA, descripcion: "Tomar evidencia antes del despacho" },
  { fase: ESTADOS.SAT, descripcion: "Firmar acta de puesta en marcha" },
  { fase: ESTADOS.SAT, descripcion: "Cargar evidencias SAT" },
  { fase: ESTADOS.SAT, descripcion: "Liberar equipo en operación" },
];

// Causas de retraso (columna causa_retraso). "otra" pide el detalle.
const CAUSAS_RETRASO = {
  cliente: "Cliente",
  proveedor: "Proveedor",
  diseno: "Diseño",
  produccion: "Producción",
  logistica: "Logística",
  interna: "Interna",
  otra: "Otra",
};

function esCriticaDePlantilla({ fase, descripcion }) {
  return ACTIVIDADES_CRITICAS.some((c) => c.fase === fase && c.descripcion === descripcion);
}

// Las que se marcan solas con su documento no pueden ser críticas: el documento es su evidencia.
function puedeSerCritica(actividad) {
  return !actividadConDocumento(actividad);
}

// Columnas DATE (medianoche local) o 'AAAA-MM-DD'.
function soloDia(fecha) {
  if (!fecha) return null;
  if (fecha instanceof Date) {
    return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  }
  const [a, m, d] = String(fecha).slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, d);
}

// Se finaliza después de su fecha de fin. hoy: hoyEnColombia() (dominio/fechaColombia.js).
function estaAtrasada(fechaFin, hoy) {
  const fin = soloDia(fechaFin);
  return Boolean(fin) && soloDia(hoy) > fin;
}

// Lo que falta de la causa de retraso, o null si está completa.
function faltaCausa({ causa_retraso: causa, causa_retraso_detalle: detalle }) {
  if (!causa) return "la causa del retraso";
  if (causa === "otra" && !String(detalle || "").trim()) return "el detalle de la causa";
  return null;
}

// Estado que queda al pedir "completada": por aprobar si es crítica.
function estadoAlFinalizar(actividad) {
  return actividad.es_critica ? POR_APROBAR : ESTADOS_TRABAJO.COMPLETADA;
}

// Pedida para finalizar (por aprobar) o finalizada: tiene quién la finalizó.
function estaFinalizadaOPorAprobar(estado) {
  return estado === ESTADOS_TRABAJO.COMPLETADA || estado === POR_APROBAR;
}

module.exports = {
  POR_APROBAR,
  PERMISO_CRITICAS,
  ACTIVIDADES_CRITICAS,
  CAUSAS_RETRASO,
  esCriticaDePlantilla,
  puedeSerCritica,
  estaAtrasada,
  faltaCausa,
  estadoAlFinalizar,
  estaFinalizadaOPorAprobar,
};
