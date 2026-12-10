// Quién responde por un proyecto (Fase 5, decisiones del usuario del 2026-12-10): el
// responsable del proyecto y los responsables de cada etapa. El "equipo del proyecto"
// (proyecto_equipo) se retiró y queda solo como historial.
//
// - Toda fase en la que está un proyecto activo tiene al menos un responsable de etapa: si no
//   tiene, queda el responsable del proyecto (al crearlo y al pasarlo de fase, también al
//   devolverlo). No bloquea el cambio de fase.
// - Por eso, el último responsable de la fase actual no se quita: primero se asigna otro.

const { esActivo } = require("./estadoProyecto");
const { ErrorUltimoResponsableEtapa } = require("./erroresFaseResponsables");

// fase: la fase a la que entra (o en la que está) el proyecto; responsables: los usuario_id
// de esa fase.
function necesitaResponsableDeEtapa(fase, responsables) {
  return esActivo(fase) && responsables.length === 0;
}

// responsable: la fila que se quiere quitar; responsables: los usuario_id de su fase.
function exigirQuitable(responsable, proyecto, responsables) {
  const esFaseActual = responsable.fase === proyecto.estado && esActivo(proyecto.estado);
  if (esFaseActual && responsables.length <= 1) {
    throw new ErrorUltimoResponsableEtapa();
  }
}

module.exports = { necesitaResponsableDeEtapa, exigirQuitable };
