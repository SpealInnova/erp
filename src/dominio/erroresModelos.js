// Modelos del proyecto, equipos fabricados y FAT por equipo (Fase 3a).

// La línea de modelo no existe en el proyecto: 404.
class ErrorLineaModeloNoEncontrada extends Error {
  constructor() {
    super("El modelo no está en este proyecto");
  }
}

// Lo pedido no cabe (más equipos que la cantidad, bajar la cantidad, quitar un modelo con
// equipos o compras, un expediente rechazado o sin liberar): 409. El mensaje dice qué hacer.
class ErrorModeloNoCabe extends Error {}

// Ya hay un expediente de ese modelo: 409. Se devuelve para enlazarlo y agregarlo al proyecto.
class ErrorModeloRepetido extends Error {
  constructor(expediente) {
    super(
      `El modelo "${expediente.modelo}" ya tiene el expediente ${expediente.codigo_expediente}: agrégalo al proyecto en "Equipos a fabricar" en vez de diseñarlo otra vez.`
    );
    this.expediente = {
      id: expediente.id,
      codigo_expediente: expediente.codigo_expediente,
      modelo: expediente.modelo,
    };
  }
}

// El responsable de la prueba FAT no existe o no está activo: 400.
class ErrorResponsableFatInvalido extends Error {
  constructor() {
    super("El responsable de la prueba FAT no existe o no está activo");
  }
}

// FAT por criterios (Fase 7b): faltan respuestas, sobran o no son válidas (400). `problemas`
// dice cuáles.
class ErrorFatCriterios extends Error {
  constructor(problemas) {
    super(
      `La prueba FAT no está completa: ${problemas.slice(0, 5).join(". ")}${problemas.length > 5 ? ` (y ${problemas.length - 5} más)` : ""}.`
    );
    this.problemas = problemas;
  }
}

// El expediente del modelo no tiene requisitos ni validaciones con qué armar el protocolo: 409.
class ErrorFatSinCriterios extends Error {
  constructor(codigoExpediente) {
    super(
      `El expediente ${codigoExpediente} no tiene requisitos de entrada ni validaciones: sin criterios no hay protocolo FAT.`
    );
  }
}

module.exports = {
  ErrorFatCriterios,
  ErrorFatSinCriterios,
  ErrorLineaModeloNoEncontrada,
  ErrorModeloNoCabe,
  ErrorModeloRepetido,
  ErrorResponsableFatInvalido,
};
