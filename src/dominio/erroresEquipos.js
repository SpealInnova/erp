class ErrorEquipoNoEncontrado extends Error {
  constructor() {
    super("Equipo no encontrado");
  }
}

class ErrorNumeroSerieEnUso extends Error {
  constructor(numeroSerie) {
    super(`El número de serie ${numeroSerie} ya está registrado en otro equipo`);
  }
}

class ErrorEquipoDeExpediente extends Error {
  constructor() {
    super(
      "Este equipo es de un modelo del proyecto: su cliente, proyecto, descripción y modelo salen del proyecto y del expediente; aquí solo se corrigen el serial, la marca y las fechas"
    );
  }
}

class ErrorEquipoConReportes extends Error {
  constructor(numeroSerie) {
    super(
      `El equipo ${numeroSerie} ya tiene reportes de servicio: su número de serie no se puede cambiar ni quitar`
    );
  }
}

module.exports = {
  ErrorEquipoNoEncontrado,
  ErrorNumeroSerieEnUso,
  ErrorEquipoDeExpediente,
  ErrorEquipoConReportes,
};
