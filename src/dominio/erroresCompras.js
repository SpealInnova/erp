// Compras conectadas (Fase 2b): requisición → OC → recepción → entrega.

// Faltan datos o no cuadran (una línea sin código, un código distinto al de su
// requisición, una línea de otra requisición): 400.
class ErrorCompraIncompleta extends Error {}

// Lo pedido no cabe en el saldo (comprar más de lo pedido, recibir o entregar de
// más) o el documento ya no admite el cambio: 409. El mensaje dice cuánto queda.
class ErrorCompraNoCabe extends Error {}

// Fase 7c: centro de costo, nivel de aprobación o línea en cuarentena que no existe: 404.
class ErrorCentroCostoNoEncontrado extends Error {
  constructor() {
    super("Centro de costo no encontrado");
  }
}
class ErrorNivelNoEncontrado extends Error {
  constructor() {
    super("Nivel de aprobación no encontrado");
  }
}
class ErrorCuarentenaNoEncontrada extends Error {
  constructor() {
    super("No se encontró lo recibido en cuarentena");
  }
}

module.exports = {
  ErrorCompraIncompleta,
  ErrorCompraNoCabe,
  ErrorCentroCostoNoEncontrado,
  ErrorNivelNoEncontrado,
  ErrorCuarentenaNoEncontrada,
};
