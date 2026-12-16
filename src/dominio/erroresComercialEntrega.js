// Comercial, entrega y servicio (Fase 4).

// La cotización ya es de otro proyecto, o es de otro cliente: 409. El mensaje nombra los códigos.
class ErrorCotizacionNoLigable extends Error {}

// La cotización de origen de un proyecto no se quita de él: 409.
class ErrorCotizacionOrigen extends Error {
  constructor(cotizacion) {
    super(
      `La cotización ${cotizacion.numero_cotizacion} es la de origen del proyecto: no se quita. Si cambió, crea una nueva versión de la cotización.`
    );
  }
}

// La cotización no está ligada a este proyecto: 404.
class ErrorCotizacionNoEsDelProyecto extends Error {
  constructor() {
    super("La cotización no es de este proyecto");
  }
}

// Con cotizaciones aceptadas el presupuesto sale de ellas: 400.
class ErrorPresupuestoAutomatico extends Error {
  constructor() {
    super(
      "El presupuesto de un proyecto con cotizaciones aceptadas sale de ellas (suma antes de IVA): no se edita a mano."
    );
  }
}

// Un ítem del acta de entrega con un serial que no está en el registro: 409.
class ErrorSerialDesconocido extends Error {
  constructor(numeroSerie) {
    super(
      `El serial ${numeroSerie} no está en el registro de equipos. Regístralo o marca el ítem como no serializado.`
    );
  }
}

// El mismo equipo dos veces en el acta de entrega: 409.
class ErrorEquipoRepetidoEnActa extends Error {
  constructor(numeroSerie) {
    super(`El equipo ${numeroSerie} está dos veces en el acta de entrega.`);
  }
}

// La falla en campo no se puede llevar al expediente (equipo sin expediente o sin hallazgos): 400.
class ErrorFallaSinDatos extends Error {}

// El expediente del modelo está rechazado: no admite cambios. 409.
class ErrorFallaExpedienteRechazado extends Error {
  constructor(expediente) {
    super(
      `El expediente ${expediente.codigo_expediente} está rechazado: no admite cambios de diseño.`
    );
  }
}

// La falla ya es un cambio de diseño: su causa sigue siendo "diseño" (Fase 7b). 409.
class ErrorFallaYaEnDiseno extends Error {
  constructor(cambio) {
    super(
      `La falla de este reporte ya es el cambio N° ${cambio.numero} del expediente ${cambio.codigo_expediente}: su causa sigue siendo "diseño" y el cambio se decide allá.`
    );
  }
}

module.exports = {
  ErrorFallaYaEnDiseno,
  ErrorCotizacionNoLigable,
  ErrorCotizacionOrigen,
  ErrorCotizacionNoEsDelProyecto,
  ErrorPresupuestoAutomatico,
  ErrorSerialDesconocido,
  ErrorEquipoRepetidoEnActa,
  ErrorFallaSinDatos,
  ErrorFallaExpedienteRechazado,
};
