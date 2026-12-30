// Mensajes de difusión (2026-12-30).

// El mensaje no existe, o el usuario no es su destinatario ni puede ver su constancia (404).
class ErrorDifusionNoEncontrada extends Error {
  constructor(mensaje = "No se encontró ese mensaje de difusión.") {
    super(mensaje);
  }
}

// Datos que faltan o no cumplen las reglas (400, con la lista de problemas).
class ErrorDatosDifusion extends Error {
  constructor(problemas) {
    super(problemas[0] || "Revisa los datos del mensaje.");
    this.problemas = problemas;
  }
}

// Ya se retiró (409).
class ErrorDifusionRetirada extends Error {
  constructor() {
    super("Este mensaje ya se retiró.");
  }
}

module.exports = { ErrorDifusionNoEncontrada, ErrorDatosDifusion, ErrorDifusionRetirada };
