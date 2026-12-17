// Niveles de aprobación por monto (Fase 7c; decisiones del usuario del 2026-12-16). Única
// fuente de las reglas:
//  - cada nivel dice desde qué monto aplica (total con IVA) y qué cargo aprueba; una OC la
//    aprueba el cargo del nivel de mayor monto que no pase su total, en un solo paso, y
//    siempre otra persona que quien la creó; el admin y el Gerente General aprueban
//    cualquiera;
//  - siempre hay un nivel desde $0 (no se quita ni cambia su monto) y no se repite el monto;
//  - los configuran solo el admin y el Gerente General (configurar_aprobaciones).
// Fase 7d (decisiones del usuario del 2026-12-17): también hay niveles de cotización. Un nivel
// de cotización aplica si se cumple cualquiera de sus condiciones: el total con IVA llega a su
// monto, algún ítem tiene un descuento mayor a descuento_desde (%) o el margen
// (dominio/margenCotizacion.js) queda por debajo de margen_hasta (%). El margen cuenta solo si
// se conoce: una cotización pasa a aprobación (o se versiona estando en ella) solo con el costo
// de todos sus ítems; las anteriores a la 7d sin costo siguen como antes y el auditor las
// muestra (D22.a). La aprueba el cargo del nivel de mayor monto que aplique, en un solo paso;
// el admin y el Gerente General aprueban cualquiera. Como antes de la 7d, quien la creó puede
// aprobarla si su cargo es el del nivel. El nivel desde $0 aplica siempre y no lleva límites;
// los niveles de OC tampoco.
const { CARGOS } = require("./catalogoCargos");
const { esSuperusuario, normalizarCargo } = require("./permisos");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("./erroresCompras");

const DOCUMENTOS = { ORDEN_COMPRA: "orden_compra", COTIZACION: "cotizacion" };
const PERMISO_CONFIGURAR = "configurar_aprobaciones";

const centavos = (v) => Math.round(Number(v) * 100);
const hayLimite = (valor) => valor !== null && valor !== undefined;
const porMontoDesc = (niveles) =>
  [...niveles].sort((a, b) => centavos(b.monto_desde) - centavos(a.monto_desde));

// El nivel que aplica a un monto: el de mayor monto_desde que no lo pase.
function nivelPara(niveles, monto) {
  return porMontoDesc(niveles).find((n) => centavos(n.monto_desde) <= centavos(monto)) || null;
}

// Qué condiciones de un nivel de cotización se cumplen: "monto", "descuento" y "margen".
// resumen: { total, descuento_max, margen } (margenCotizacion.resumenCotizacion).
function condicionesQueAplican(nivel, resumen) {
  const cumple = [];
  if (centavos(nivel.monto_desde) <= centavos(resumen.total)) cumple.push("monto");
  if (hayLimite(nivel.descuento_desde) && resumen.descuento_max > Number(nivel.descuento_desde)) {
    cumple.push("descuento");
  }
  if (
    hayLimite(nivel.margen_hasta) &&
    resumen.margen !== null &&
    resumen.margen < Number(nivel.margen_hasta)
  ) {
    cumple.push("margen");
  }
  return cumple;
}

// El nivel que aprueba una cotización: el de mayor monto con alguna condición cumplida.
function nivelCotizacion(niveles, resumen) {
  return porMontoDesc(niveles).find((n) => condicionesQueAplican(n, resumen).length > 0) || null;
}

const pct = (v) => `${Number(v).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
const pesos = (v) =>
  `$${Number(v).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Por qué le toca a ese nivel, en palabras: ["total con IVA desde $X", "descuento de…"].
function motivosNivel(nivel, resumen) {
  if (!nivel) return [];
  const textos = {
    monto: `total con IVA desde ${pesos(nivel.monto_desde)}`,
    descuento: `descuento de ${pct(resumen.descuento_max)}, mayor a ${pct(nivel.descuento_desde || 0)}`,
    margen: `margen de ${pct(resumen.margen)}, menor a ${pct(nivel.margen_hasta || 0)}`,
  };
  // el nivel desde $0 aplica siempre: no hay un motivo que decir
  return condicionesQueAplican(nivel, resumen)
    .filter((c) => c !== "monto" || nivel.monto_desde > 0)
    .map((c) => textos[c]);
}

function puedeAprobar(usuario, nivel) {
  if (!usuario || !usuario.activo) return false;
  if (esSuperusuario(usuario)) return true;
  return Boolean(nivel) && normalizarCargo(usuario.cargo) === normalizarCargo(nivel.cargo);
}

// El cargo es del catálogo; el monto no se repite; los límites de descuento y margen son solo
// de los niveles de cotización por encima de $0. 400 o 409.
function validarNivel(
  niveles,
  { id = null, monto_desde: monto, cargo, descuento_desde = null, margen_hasta = null },
  documento = DOCUMENTOS.ORDEN_COMPRA
) {
  const canonico = CARGOS.find((c) => normalizarCargo(c) === normalizarCargo(cargo));
  if (!canonico) {
    throw new ErrorCompraIncompleta(`"${cargo}" no es un cargo del catálogo.`);
  }
  if (!(Number(monto) >= 0)) {
    throw new ErrorCompraIncompleta("El monto desde el que aplica no puede ser negativo.");
  }
  const conLimites = hayLimite(descuento_desde) || hayLimite(margen_hasta);
  if (conLimites && documento !== DOCUMENTOS.COTIZACION) {
    throw new ErrorCompraIncompleta(
      "Los límites de descuento y margen son solo de las cotizaciones."
    );
  }
  if (conLimites && centavos(monto) === 0) {
    throw new ErrorCompraIncompleta(
      "El nivel desde $0 aplica siempre: no lleva límites de descuento ni de margen."
    );
  }
  if (hayLimite(descuento_desde) && !(descuento_desde >= 0 && descuento_desde <= 100)) {
    throw new ErrorCompraIncompleta("El descuento va de 0 % a 100 %.");
  }
  if (hayLimite(margen_hasta) && !(margen_hasta >= -100 && margen_hasta <= 100)) {
    throw new ErrorCompraIncompleta("El margen va de -100 % a 100 %.");
  }
  const anterior = id ? niveles.find((n) => n.id === id) : null;
  if (anterior && centavos(anterior.monto_desde) === 0 && centavos(monto) !== 0) {
    throw new ErrorCompraNoCabe("El nivel desde $0 siempre existe: solo se cambia su cargo.");
  }
  const repetido = niveles.find((n) => n.id !== id && centavos(n.monto_desde) === centavos(monto));
  if (repetido) {
    throw new ErrorCompraNoCabe(
      `Ya hay un nivel desde ese monto (lo aprueba ${repetido.cargo}): cambia ese.`
    );
  }
  return {
    monto_desde: Number(monto),
    cargo: canonico,
    descuento_desde: hayLimite(descuento_desde) ? Number(descuento_desde) : null,
    margen_hasta: hayLimite(margen_hasta) ? Number(margen_hasta) : null,
  };
}

function exigirQuitable(nivel) {
  if (centavos(nivel.monto_desde) === 0) {
    throw new ErrorCompraNoCabe("El nivel desde $0 siempre existe: no se quita.");
  }
}

module.exports = {
  DOCUMENTOS,
  PERMISO_CONFIGURAR,
  nivelPara,
  condicionesQueAplican,
  nivelCotizacion,
  motivosNivel,
  puedeAprobar,
  validarNivel,
  exigirQuitable,
};
