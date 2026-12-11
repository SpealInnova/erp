// Módulo lógico, planificación y precarga del FO-ID-001 (Fase 6d).

// "Cargar los del FO-ID-001" en una sección que ya tiene registros: 409.
class ErrorSeccionConRegistros extends Error {
  constructor() {
    super(
      "Esta sección ya tiene registros: las filas del FO-ID-001 solo se cargan en una sección vacía"
    );
  }
}

// La salida relacionada de una verificación no existe o es de otro expediente: 400.
class ErrorSalidaInvalida extends Error {
  constructor() {
    super("Elige una salida de diseño de este expediente");
  }
}

module.exports = { ErrorSeccionConRegistros, ErrorSalidaInvalida };
