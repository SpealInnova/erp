// Errores del módulo de producción de los operarios (Fase 8a).

// La tarea no existe o no es del operario (404: no revela tareas de otras personas).
class ErrorTareaNoAsignada extends Error {
  constructor() {
    super("Esta tarea no existe o ya no está asignada a ti.");
  }
}

// Iniciar, pausar o finalizar cuando el estado no lo permite (409).
class ErrorEstadoTarea extends Error {}

// Finalizar sin ninguna foto o evidencia (409).
class ErrorTareaSinEvidencia extends Error {
  constructor() {
    super("Para finalizar la tarea sube al menos una foto o evidencia.");
  }
}

// El equipo (serial) elegido no es del proyecto de la actividad (400).
class ErrorEquipoInvalido extends Error {
  constructor() {
    super("El equipo elegido no es de este proyecto.");
  }
}

class ErrorNovedadNoEncontrada extends Error {
  constructor() {
    super("Novedad no encontrada.");
  }
}

// Responder una novedad que ya se atendió (409).
class ErrorNovedadAtendida extends Error {
  constructor() {
    super("Esta novedad ya fue atendida.");
  }
}

// Asignar o reasignar a un operario con fecha de fin anterior a hoy (409, Fase 8a-2).
class ErrorFechaAsignacion extends Error {}

module.exports = {
  ErrorFechaAsignacion,
  ErrorTareaNoAsignada,
  ErrorEstadoTarea,
  ErrorTareaSinEvidencia,
  ErrorEquipoInvalido,
  ErrorNovedadNoEncontrada,
  ErrorNovedadAtendida,
};
