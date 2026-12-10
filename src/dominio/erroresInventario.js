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

// Carga inicial: el archivo falta o no es un Excel que se pueda leer (400).
class ErrorArchivoCarga extends Error {}

// Carga inicial con errores en las filas: no se carga nada (400). detalle: { errores }.
class ErrorCargaConErrores extends Error {
  constructor(errores) {
    super(
      errores.length === 1
        ? "El archivo tiene 1 error: corrígelo y vuelve a subirlo. No se cargó nada."
        : `El archivo tiene ${errores.length} errores: corrígelos y vuelve a subirlo. No se cargó nada.`
    );
    this.detalle = { errores };
  }
}

module.exports = {
  ErrorArchivoCarga,
  ErrorCargaConErrores,
  ErrorItemInventarioNoEncontrado,
  ErrorCodigoInventarioDuplicado,
  ErrorMovimientoInventario,
  ErrorMovimientoIncompleto,
  ErrorItemConStock,
};
