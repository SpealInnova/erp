// Gestión de riesgos del expediente de diseño (Fase 6a: FO-ID-009 y FO-ID-010).

// Aprobar el plan sin registrarlo o con datos por llenar: 409.
class ErrorPlanIncompleto extends Error {
  constructor(faltan) {
    super(
      faltan.length
        ? `El plan de gestión de riesgos no se puede aprobar. Falta: ${faltan.join(", ")}.`
        : "Registra el plan de gestión de riesgos antes de aprobarlo"
    );
    this.detalle = { faltan };
  }
}

// Un criterio que no existe, que calcula el ERP o "no aplica" donde no se admite: 400.
class ErrorCriterioInvalido extends Error {}

// Marcar la gestión de riesgos como aprobada con criterios sin cumplir o riesgos no
// aceptables: 409.
class ErrorPreliberacionIncompleta extends Error {
  constructor(faltan) {
    super(`La gestión de riesgos no se puede marcar como aprobada. Falta: ${faltan.join("; ")}.`);
    this.detalle = { faltan };
  }
}

module.exports = { ErrorPlanIncompleto, ErrorCriterioInvalido, ErrorPreliberacionIncompleta };
