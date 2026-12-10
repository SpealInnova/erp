class ErrorProyectoNoEncontrado extends Error {
  constructor() {
    super("Proyecto no encontrado");
  }
}

class ErrorClienteInvalido extends Error {
  constructor() {
    super("El cliente indicado no existe");
  }
}

class ErrorResponsableInvalido extends Error {
  constructor() {
    super("El responsable indicado no existe o no está activo");
  }
}

class ErrorCotizacionInvalida extends Error {
  constructor() {
    super(
      "La cotización indicada no existe, no está aceptada, o no corresponde al cliente del proyecto"
    );
  }
}

class ErrorCodigoPryDuplicado extends Error {
  constructor() {
    super("Ya existe un proyecto con ese código");
  }
}

// Un proyecto no se cierra mientras tenga actividades sin completar.
// pendientes: { fase: cantidad }.
class ErrorActividadesPendientes extends Error {
  constructor(mensaje, pendientes) {
    super(mensaje);
    this.pendientes = pendientes;
  }
}

class ErrorPasswordInvalida extends Error {
  constructor() {
    super("Contraseña incorrecta");
  }
}

// Pasar a una fase exige el documento de dominio/requisitosDeFase.js.
// faltantes: en el formato de "Falta por completar".
class ErrorFaseSinDocumento extends Error {
  constructor(mensaje, faltantes) {
    super(mensaje);
    this.faltantes = faltantes;
  }
}

// Devolver el proyecto a una fase anterior exige el motivo.
class ErrorRetrocesoSinMotivo extends Error {
  constructor() {
    super("Para devolver el proyecto a una fase anterior escribe el motivo.");
  }
}

module.exports = {
  ErrorProyectoNoEncontrado,
  ErrorClienteInvalido,
  ErrorResponsableInvalido,
  ErrorCotizacionInvalida,
  ErrorCodigoPryDuplicado,
  ErrorPasswordInvalida,
  ErrorActividadesPendientes,
  ErrorFaseSinDocumento,
  ErrorRetrocesoSinMotivo,
};
