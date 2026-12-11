// Evaluación de impacto de los cambios de diseño (Fase 6c).

// Aprobar un cambio sin la evaluación de impacto completa: 409.
class ErrorImpactoIncompleto extends Error {
  constructor(faltan) {
    super(
      `El cambio no se puede aprobar sin la evaluación de impacto. Falta: ${faltan.join(", ")}.`
    );
    this.detalle = { faltan };
  }
}

// Editar la evaluación de un cambio ya decidido o de un expediente rechazado: 409.
class ErrorImpactoNoEditable extends Error {}

// Un riesgo afectado que no es de este expediente: 400.
class ErrorRiesgoAfectadoInvalido extends Error {
  constructor() {
    super("Elige un riesgo de este expediente");
  }
}

module.exports = { ErrorImpactoIncompleto, ErrorImpactoNoEditable, ErrorRiesgoAfectadoInvalido };
