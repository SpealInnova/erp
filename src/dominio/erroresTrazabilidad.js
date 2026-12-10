// Trazabilidad del diseño (Fase 3b).

// Aprobar con restricciones sin escribirlas: 400.
class ErrorRestriccionesFaltantes extends Error {
  constructor() {
    super("Escribe las restricciones o condiciones de la liberación (FO-ID-001, Liberación)");
  }
}

// La transferencia ya tiene su "recibido": 409.
class ErrorTransferenciaYaRecibida extends Error {
  constructor(transferencia) {
    super(
      `Esta transferencia ya se confirmó como recibida${
        transferencia.recibido_por_nombre ? ` por ${transferencia.recibido_por_nombre}` : ""
      }`
    );
  }
}

// El requisito elegido no existe o es de otro expediente: 400.
class ErrorRequisitoInvalido extends Error {
  constructor() {
    super("Elige un requisito de entrada de este expediente");
  }
}

module.exports = { ErrorRestriccionesFaltantes, ErrorTransferenciaYaRecibida, ErrorRequisitoInvalido };
