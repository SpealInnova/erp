const { resumirFaltantes } = require("./datosObligatorios");

class ErrorCotizacionNoEncontrada extends Error {
  constructor() {
    super("Cotización no encontrada");
  }
}

class ErrorClienteNoExiste extends Error {
  constructor() {
    super("El cliente indicado no existe");
  }
}

class ErrorAsesorNoExiste extends Error {
  constructor() {
    super("El asesor comercial indicado no existe o no está activo");
  }
}

class ErrorCotizacionNoEditable extends Error {
  constructor() {
    super("Solo se puede editar una cotización en estado borrador");
  }
}

class ErrorItemsVacios extends Error {
  constructor() {
    super("La cotización debe tener al menos un ítem");
  }
}

// No se envía al cliente mientras falten datos obligatorios.
class ErrorDatosIncompletos extends Error {
  // accion: lo que no se puede hacer (Fase 7d: también "pasar la cotización a aprobación").
  constructor(faltantes, accion = "enviar la cotización") {
    super(`No se puede ${accion}. Falta: ${resumirFaltantes(faltantes)}.`);
    this.faltantes = faltantes;
  }
}

module.exports = {
  ErrorCotizacionNoEncontrada,
  ErrorClienteNoExiste,
  ErrorAsesorNoExiste,
  ErrorCotizacionNoEditable,
  ErrorItemsVacios,
  ErrorDatosIncompletos,
};
