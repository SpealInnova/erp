class ErrorItemInventarioNoEncontrado extends Error {
  constructor() {
    super("Ítem de inventario no encontrado");
  }
}

class ErrorCodigoInventarioDuplicado extends Error {
  constructor(codigo) {
    super(`Ya existe un ítem de inventario con el código ${codigo}.`);
  }
}

// El movimiento no cabe en el stock o el préstamo (409). El mensaje dice cuánto hay.
class ErrorMovimientoInventario extends Error {}

// Faltan datos que el tipo de movimiento exige (400).
class ErrorMovimientoIncompleto extends Error {}

class ErrorItemConStock extends Error {
  constructor() {
    super(
      "No se puede eliminar un ítem con cantidad en almacén o prestada: primero déjalo en cero con un ajuste."
    );
  }
}

module.exports = {
  ErrorItemInventarioNoEncontrado,
  ErrorCodigoInventarioDuplicado,
  ErrorMovimientoInventario,
  ErrorMovimientoIncompleto,
  ErrorItemConStock,
};
