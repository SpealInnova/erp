const { resumirFaltantes } = require("./liberacionExpediente");

class ErrorExpedienteNoEncontrado extends Error {
  constructor() {
    super("Expediente de diseño no encontrado");
  }
}

class ErrorProyectoNoExiste extends Error {
  constructor() {
    super("El proyecto indicado no existe");
  }
}

class ErrorResponsableNoExiste extends Error {
  constructor() {
    super("El responsable de diseño indicado no existe o no está activo");
  }
}

class ErrorExpedienteNoEditable extends Error {
  constructor() {
    super("Solo se puede editar un expediente en estado pendiente");
  }
}

// No se aprueba mientras falte algo (sí con restricciones).
class ErrorExpedienteIncompleto extends Error {
  constructor(faltantes) {
    super(
      `No se puede aprobar el expediente; con faltantes solo puede quedar aprobado con restricciones o rechazado. Falta: ${resumirFaltantes(faltantes)}.`
    );
    this.faltantes = faltantes;
  }
}

// Fase 7b (fila 4.7): con un incumplimiento crítico no se libera, ni con restricciones.
class ErrorIncumplimientoCritico extends Error {
  constructor(incumplimientos) {
    super(
      `No se puede liberar el expediente, ni con restricciones, con incumplimientos críticos: ${incumplimientos
        .map((i) => i.etiqueta)
        .join(". ")}. Corrígelos o rechaza el expediente.`
    );
    this.incumplimientos = incumplimientos;
  }
}

// Fase 7b (fila 4.2): el código del diseño no se repite.
class ErrorCodigoDisenoRepetido extends Error {
  constructor(existente) {
    super(
      existente
        ? `El código de diseño ${existente.codigo_diseno} ya es del expediente ${existente.codigo_expediente}${existente.deleted_at ? " (eliminado)" : ""}.`
        : "Ese código de diseño ya está en otro expediente."
    );
  }
}

module.exports = {
  ErrorExpedienteNoEncontrado,
  ErrorProyectoNoExiste,
  ErrorResponsableNoExiste,
  ErrorExpedienteNoEditable,
  ErrorExpedienteIncompleto,
  ErrorIncumplimientoCritico,
  ErrorCodigoDisenoRepetido,
};
