class ErrorTablaNoPermitida extends Error {
  constructor() {
    super("No se permiten adjuntos para ese tipo de registro");
  }
}

class ErrorRegistroNoExiste extends Error {
  constructor() {
    super("El registro al que se intenta adjuntar el archivo no existe");
  }
}

class ErrorArchivoNoEncontrado extends Error {
  constructor() {
    super("Archivo adjunto no encontrado");
  }
}

class ErrorArchivoRequerido extends Error {
  constructor() {
    super("Debes adjuntar un archivo");
  }
}

class ErrorTipoArchivoNoPermitido extends Error {
  constructor(mensaje = "Tipo de archivo no permitido. Solo se aceptan imágenes y PDF") {
    super(mensaje);
  }
}

// Fase 6b: el expediente admite hasta 25 MB; los demás documentos, 10 MB.
class ErrorArchivoMuyGrande extends Error {}

// Fase 6b: el expediente (o el cambio) ya se decidió y sus archivos no cambian (409).
class ErrorArchivoNoEditable extends Error {}

module.exports = {
  ErrorTablaNoPermitida,
  ErrorRegistroNoExiste,
  ErrorArchivoNoEncontrado,
  ErrorArchivoRequerido,
  ErrorTipoArchivoNoPermitido,
  ErrorArchivoMuyGrande,
  ErrorArchivoNoEditable,
};
