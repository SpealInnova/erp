class ErrorResponsableYaAsignado extends Error {
  constructor() {
    super("Esa persona ya es responsable de esta etapa");
  }
}

class ErrorResponsableEtapaNoEncontrado extends Error {
  constructor() {
    super("Responsable de etapa no encontrado");
  }
}

class ErrorResponsableEtapaInvalido extends Error {
  constructor() {
    super("La persona indicada no existe o está inactiva");
  }
}

// Fase 5: la fase actual de un proyecto activo siempre tiene quién responda.
class ErrorUltimoResponsableEtapa extends Error {
  constructor() {
    super(
      "Es el único responsable de la etapa en la que está el proyecto. Asigna otro antes de quitarlo."
    );
  }
}

module.exports = {
  ErrorUltimoResponsableEtapa,
  ErrorResponsableYaAsignado,
  ErrorResponsableEtapaNoEncontrado,
  ErrorResponsableEtapaInvalido,
};
