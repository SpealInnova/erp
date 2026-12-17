// Inspección al recibir (Fase 7c, fila 5.6 de la retroalimentación de Calidad; decisiones
// del usuario del 2026-12-16). Única fuente de las reglas:
//  - lo que se recibe de un ítem con requiere_inspeccion no entra al kardex: queda en
//    cuarentena (recepciones_oc_cuarentena), no disponible, y cuenta como recibido para la OC;
//  - Calidad (permiso liberar_cuarentena), otra persona que quien recibió, decide una sola
//    vez cuánto acepta y cuánto rechaza; las dos suman lo recibido y rechazar pide el motivo;
//  - lo aceptado entra al kardex al neto sin IVA de la OC; lo rechazado deja de contar como
//    recibido (la OC lo vuelve a tener pendiente) y queda por devolver al proveedor.
const { redondear } = require("./inventario");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("./erroresCompras");

const PERMISO_LIBERAR = "liberar_cuarentena";
// Lo que lleva más de estos días sin decidir lo muestra el auditor (D21.a).
const DIAS_ALERTA = 15;

const ESTADOS = {
  EN_CUARENTENA: "en_cuarentena",
  ACEPTADA: "aceptada",
  RECHAZADA: "rechazada",
  PARCIAL: "parcial",
};

const TEXTO_ESTADO = {
  en_cuarentena: "En cuarentena",
  aceptada: "Aceptada",
  rechazada: "Rechazada",
  parcial: "Aceptada en parte",
};

function estadoLinea(linea) {
  if (!linea.decidido_en) return ESTADOS.EN_CUARENTENA;
  if (!(Number(linea.cantidad_rechazada) > 0)) return ESTADOS.ACEPTADA;
  if (!(Number(linea.cantidad_aceptada) > 0)) return ESTADOS.RECHAZADA;
  return ESTADOS.PARCIAL;
}

const vacio = (v) => v === null || v === undefined || String(v).trim() === "";

// La decisión de Calidad sobre una línea en cuarentena. Devuelve { aceptada, rechazada,
// motivo, observaciones } o lanza 409 (ya decidida) o 400 (no cuadra).
function validarDecision(linea, datos) {
  if (linea.decidido_en) {
    throw new ErrorCompraNoCabe(
      `Lo recibido de "${linea.descripcion}" ya se decidió: ${TEXTO_ESTADO[estadoLinea(linea)].toLowerCase()}.`
    );
  }
  const aceptada = redondear(Number(datos.cantidad_aceptada) || 0);
  const rechazada = redondear(Number(datos.cantidad_rechazada) || 0);
  const recibida = redondear(Number(linea.cantidad));
  if (aceptada < 0 || rechazada < 0) {
    throw new ErrorCompraIncompleta("Las cantidades aceptada y rechazada no pueden ser negativas.");
  }
  if (redondear(aceptada + rechazada) !== recibida) {
    throw new ErrorCompraIncompleta(
      `Lo aceptado más lo rechazado debe ser lo recibido: ${recibida} ${linea.unidad || ""}`.trim() +
        "."
    );
  }
  const motivo = vacio(datos.motivo_rechazo) ? null : String(datos.motivo_rechazo).trim();
  if (rechazada > 0 && !motivo) {
    throw new ErrorCompraIncompleta("Escribe el motivo del rechazo.");
  }
  return {
    aceptada,
    rechazada,
    motivo: rechazada > 0 ? motivo : null,
    observaciones: vacio(datos.observaciones) ? null : String(datos.observaciones).trim(),
  };
}

module.exports = {
  PERMISO_LIBERAR,
  DIAS_ALERTA,
  ESTADOS,
  TEXTO_ESTADO,
  estadoLinea,
  validarDecision,
};
