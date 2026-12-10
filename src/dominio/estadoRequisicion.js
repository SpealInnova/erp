const { ErrorTransicionInvalida } = require("./erroresEstado");

const ESTADOS = {
  SOLICITADA: "solicitada",
  EN_COTIZACION: "en_cotizacion",
  CONVERTIDA_OC: "convertida_oc",
  CERRADA: "cerrada",
};

const TRANSICIONES_PERMITIDAS = {
  [ESTADOS.SOLICITADA]: [ESTADOS.EN_COTIZACION],
  [ESTADOS.EN_COTIZACION]: [ESTADOS.CONVERTIDA_OC],
  [ESTADOS.CONVERTIDA_OC]: [ESTADOS.CERRADA],
  [ESTADOS.CERRADA]: [],
};

// Una requisición desde almacén no se cotiza ni se compra: se entrega y se
// cierra (Fase 2b; se cierra sola al entregar todo).
function puedeTransicionar(estadoActual, estadoDestino, { procedencia } = {}) {
  const permitidos = TRANSICIONES_PERMITIDAS[estadoActual];
  if (!permitidos) {
    throw new Error(`Estado actual desconocido: ${estadoActual}`);
  }
  if (estadoActual === ESTADOS.SOLICITADA && estadoDestino === ESTADOS.CERRADA) {
    return procedencia === "almacen";
  }
  return permitidos.includes(estadoDestino);
}

function transicionar(estadoActual, estadoDestino, contexto = {}) {
  if (!puedeTransicionar(estadoActual, estadoDestino, contexto)) {
    throw new ErrorTransicionInvalida(estadoActual, estadoDestino);
  }
  return estadoDestino;
}

module.exports = { ESTADOS, puedeTransicionar, transicionar };
