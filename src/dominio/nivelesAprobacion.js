// Niveles de aprobación por monto (Fase 7c; decisiones del usuario del 2026-12-16). Única
// fuente de las reglas:
//  - cada nivel dice desde qué monto aplica (total con IVA) y qué cargo aprueba; una OC la
//    aprueba el cargo del nivel de mayor monto que no pase su total, en un solo paso, y
//    siempre otra persona que quien la creó; el admin y el Gerente General aprueban
//    cualquiera;
//  - siempre hay un nivel desde $0 (no se quita ni cambia su monto) y no se repite el monto;
//  - los configuran solo el admin y el Gerente General (configurar_aprobaciones).
// La 7d suma los límites de las cotizaciones.
const { CARGOS } = require("./catalogoCargos");
const { esSuperusuario, normalizarCargo } = require("./permisos");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("./erroresCompras");

const DOCUMENTOS = { ORDEN_COMPRA: "orden_compra" };
const PERMISO_CONFIGURAR = "configurar_aprobaciones";

const centavos = (v) => Math.round(Number(v) * 100);

// El nivel que aplica a un monto: el de mayor monto_desde que no lo pase.
function nivelPara(niveles, monto) {
  return (
    [...niveles]
      .sort((a, b) => centavos(b.monto_desde) - centavos(a.monto_desde))
      .find((n) => centavos(n.monto_desde) <= centavos(monto)) || null
  );
}

function puedeAprobar(usuario, nivel) {
  if (!usuario || !usuario.activo) return false;
  if (esSuperusuario(usuario)) return true;
  return Boolean(nivel) && normalizarCargo(usuario.cargo) === normalizarCargo(nivel.cargo);
}

// El cargo es del catálogo; el monto no se repite. 400 o 409.
function validarNivel(niveles, { id = null, monto_desde: monto, cargo }) {
  const canonico = CARGOS.find((c) => normalizarCargo(c) === normalizarCargo(cargo));
  if (!canonico) {
    throw new ErrorCompraIncompleta(`"${cargo}" no es un cargo del catálogo.`);
  }
  if (!(Number(monto) >= 0)) {
    throw new ErrorCompraIncompleta("El monto desde el que aplica no puede ser negativo.");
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
  return { monto_desde: Number(monto), cargo: canonico };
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
  puedeAprobar,
  validarNivel,
  exigirQuitable,
};
