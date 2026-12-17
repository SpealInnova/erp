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

// Aprobar el módulo lógico sin todo lo demás completo (Fase 6e): 409, con lo que falta.
class ErrorModuloIncompleto extends Error {
  constructor(faltan) {
    super(
      `El módulo lógico no se puede aprobar. Falta: ${faltan.map((f) => f.etiqueta).join(", ")}.`
    );
    this.detalle = { faltan };
  }
}

// "Cargar los de la cotización" (Fase 7d) sin requisitos técnicos nuevos en las cotizaciones
// aceptadas del proyecto: 409.
class ErrorSinRequisitosCotizacion extends Error {
  constructor() {
    super(
      "No hay requisitos técnicos nuevos en las cotizaciones aceptadas del proyecto: ya están todos o no se registraron."
    );
  }
}

module.exports = {
  ErrorSeccionConRegistros,
  ErrorSalidaInvalida,
  ErrorModuloIncompleto,
  ErrorSinRequisitosCotizacion,
};
