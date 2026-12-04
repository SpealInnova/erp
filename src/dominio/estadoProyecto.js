const { ErrorTransicionInvalida } = require("./erroresEstado");

const ESTADOS = {
  PROSPECTO: "prospecto",
  PLANEACION: "planeacion",
  DISENO: "diseno",
  COMPRAS: "compras",
  PRODUCCION: "produccion",
  CALIDAD_FAT: "calidad_fat",
  LOGISTICA: "logistica",
  INSTALACION: "instalacion",
  SAT: "sat",
  SEGUIMIENTO: "seguimiento",
  CERRADO: "cerrado",
  CANCELADO: "cancelado",
};

const TRANSICIONES_PERMITIDAS = {
  [ESTADOS.PROSPECTO]: [ESTADOS.PLANEACION, ESTADOS.CANCELADO],
  [ESTADOS.PLANEACION]: [ESTADOS.DISENO, ESTADOS.CANCELADO],
  [ESTADOS.DISENO]: [ESTADOS.COMPRAS, ESTADOS.CANCELADO],
  [ESTADOS.COMPRAS]: [ESTADOS.PRODUCCION, ESTADOS.CANCELADO],
  [ESTADOS.PRODUCCION]: [ESTADOS.CALIDAD_FAT, ESTADOS.CANCELADO],
  [ESTADOS.CALIDAD_FAT]: [ESTADOS.LOGISTICA, ESTADOS.CANCELADO],
  [ESTADOS.LOGISTICA]: [ESTADOS.INSTALACION, ESTADOS.CANCELADO],
  [ESTADOS.INSTALACION]: [ESTADOS.SAT, ESTADOS.CANCELADO],
  [ESTADOS.SAT]: [ESTADOS.SEGUIMIENTO, ESTADOS.CANCELADO],
  [ESTADOS.SEGUIMIENTO]: [ESTADOS.CERRADO, ESTADOS.CANCELADO],
  [ESTADOS.CERRADO]: [],
  [ESTADOS.CANCELADO]: [],
};

// Un proyecto cerrado o cancelado ya no está activo: no se le ligan documentos
// nuevos (reportes, actas, requisiciones, expedientes, equipos, tareas).
const ESTADOS_INACTIVOS = [ESTADOS.CERRADO, ESTADOS.CANCELADO];

function esActivo(estado) {
  return !ESTADOS_INACTIVOS.includes(estado);
}

function puedeTransicionar(estadoActual, estadoDestino) {
  const permitidos = TRANSICIONES_PERMITIDAS[estadoActual];
  if (!permitidos) {
    throw new Error(`Estado actual desconocido: ${estadoActual}`);
  }
  return permitidos.includes(estadoDestino);
}

function transicionar(estadoActual, estadoDestino) {
  if (!puedeTransicionar(estadoActual, estadoDestino)) {
    throw new ErrorTransicionInvalida(estadoActual, estadoDestino);
  }
  return estadoDestino;
}

// Fases de trabajo en orden (sin las salidas cerrado y cancelado).
const FASES_EN_ORDEN = [
  ESTADOS.PROSPECTO,
  ESTADOS.PLANEACION,
  ESTADOS.DISENO,
  ESTADOS.COMPRAS,
  ESTADOS.PRODUCCION,
  ESTADOS.CALIDAD_FAT,
  ESTADOS.LOGISTICA,
  ESTADOS.INSTALACION,
  ESTADOS.SAT,
  ESTADOS.SEGUIMIENTO,
];

// Devolver el proyecto a una fase anterior (con motivo, p. ej. una FAT fallida
// vuelve a Producción). No desde cerrado ni cancelado.
function puedeRetroceder(estadoActual, estadoDestino) {
  const actual = FASES_EN_ORDEN.indexOf(estadoActual);
  const destino = FASES_EN_ORDEN.indexOf(estadoDestino);
  return actual > 0 && destino >= 0 && destino < actual;
}

function fasesAnteriores(estadoActual) {
  const actual = FASES_EN_ORDEN.indexOf(estadoActual);
  return actual > 0 ? FASES_EN_ORDEN.slice(0, actual) : [];
}

// La fase siguiente del flujo (null en seguimiento, cerrado y cancelado).
function faseSiguiente(estadoActual) {
  const actual = FASES_EN_ORDEN.indexOf(estadoActual);
  return actual >= 0 && actual < FASES_EN_ORDEN.length - 1 ? FASES_EN_ORDEN[actual + 1] : null;
}

// Nombre de cada fase para mensajes y avisos (el mismo de la interfaz).
const TEXTO_ESTADO = {
  [ESTADOS.PROSPECTO]: "Prospecto",
  [ESTADOS.PLANEACION]: "Planeación",
  [ESTADOS.DISENO]: "Diseño",
  [ESTADOS.COMPRAS]: "Compras",
  [ESTADOS.PRODUCCION]: "Producción",
  [ESTADOS.CALIDAD_FAT]: "Calidad / FAT",
  [ESTADOS.LOGISTICA]: "Logística",
  [ESTADOS.INSTALACION]: "Instalación",
  [ESTADOS.SAT]: "SAT",
  [ESTADOS.SEGUIMIENTO]: "Seguimiento",
  [ESTADOS.CERRADO]: "Cerrado",
  [ESTADOS.CANCELADO]: "Cancelado",
};

module.exports = {
  ESTADOS,
  ESTADOS_INACTIVOS,
  TEXTO_ESTADO,
  FASES_EN_ORDEN,
  esActivo,
  puedeTransicionar,
  transicionar,
  puedeRetroceder,
  fasesAnteriores,
  faseSiguiente,
  ErrorTransicionInvalida,
};
