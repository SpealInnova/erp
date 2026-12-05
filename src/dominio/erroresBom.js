// Lista de materiales (BOM) del expediente (Fase 2c). Los datos que faltan o no
// cuadran y lo que no cabe usan los errores de compras (erroresCompras.js: 400 y 409).

class ErrorLineaBomNoEncontrada extends Error {
  constructor() {
    super("La línea de la lista de materiales no existe");
  }
}

module.exports = { ErrorLineaBomNoEncontrada };
