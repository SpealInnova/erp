class ErrorActividadNoEncontrada extends Error {
  constructor() {
    super("Actividad de proyecto no encontrada");
  }
}

// Las actividades ligadas a un documento (dominio/requisitosDeFase.js) se marcan
// solas: a mano no se completan sin el documento ni se reabren mientras exista.
class ErrorActividadConDocumento extends Error {}

// Actividades críticas (Fase 7a, dominio/actividadesCriticas.js): finalizarla sin evidencia,
// aprobar una que no está por aprobar, o marcar o desmarcar una que no se puede (409).
class ErrorActividadCritica extends Error {}

// Finalizar después de la fecha de fin sin la causa del retraso (409). requiere: lo que falta,
// para que la pantalla la pida y vuelva a intentar.
class ErrorCausaRetraso extends Error {
  constructor(mensaje, requiere) {
    super(mensaje);
    this.requiere = requiere;
  }
}

// Devolver una actividad crítica sin el motivo (400).
class ErrorDevolucionSinMotivo extends Error {
  constructor() {
    super("Para devolver la actividad escribe el motivo.");
  }
}

module.exports = {
  ErrorActividadNoEncontrada,
  ErrorActividadConDocumento,
  ErrorActividadCritica,
  ErrorCausaRetraso,
  ErrorDevolucionSinMotivo,
};
