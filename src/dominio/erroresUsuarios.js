class ErrorCorreoDuplicado extends Error {
  constructor() {
    super("Ya existe un usuario con ese correo");
  }
}

class ErrorCedulaDuplicada extends Error {
  constructor() {
    super("Ya existe un usuario con esa cédula");
  }
}

class ErrorUsuarioNoEncontrado extends Error {
  constructor() {
    super("Usuario no encontrado");
  }
}

class ErrorUsuarioDesactivado extends Error {
  constructor(mensaje = "El usuario está desactivado: actívalo antes de reenviar el enlace.") {
    super(mensaje);
  }
}

module.exports = {
  ErrorCorreoDuplicado,
  ErrorCedulaDuplicada,
  ErrorUsuarioNoEncontrado,
  ErrorUsuarioDesactivado,
};
