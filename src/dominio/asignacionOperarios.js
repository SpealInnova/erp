// Quién asigna, supervisa y ve a los operarios (Fase 8a del 2026-12-28 y 8a-2 del 2026-12-29).
//
// - Asignan a un operario como responsable de una actividad: los supervisores de producción en
//   cualquier etapa (permiso asignar_operarios: Director de Operaciones y Producción, Jefe
//   Produccion de Equipos, Jefe de Produccion e Instalaciones y Jefe de Soporte Tecnico y
//   mantenimiento), el responsable de esa etapa en ese proyecto (proyecto_fase_responsables) y,
//   como siempre, admin y Gerente General. Asignar a quien no es operario sigue igual que antes.
// - Nunca se asigna una tarea a un operario con fecha de fin anterior a hoy.
// - Panel de Producción: completo (con los indicadores de cada operario) con ver_panel_produccion;
//   el responsable de una etapa ve solo sus etapas, sin indicadores por persona; los demás, nada.
// - Los avisos de los operarios (novedades, atrasos, no disponibilidad, periodos olvidados) llegan
//   a los supervisores por su cargo (no a admin ni al Gerente General) y a los responsables de la
//   etapa.
const { tienePermiso, normalizarCargo, SUPERVISORES_PRODUCCION } = require("./permisos");
const { esOperario } = require("./operarios");

const PERMISO_ASIGNAR = "asignar_operarios";
const PERMISO_PANEL = "ver_panel_produccion";

const MENSAJE_SIN_PERMISO =
  "Asignar una actividad a un operario lo hacen los supervisores de producción (Director de Operaciones, Jefe Produccion de Equipos, Jefe de Produccion e Instalaciones o Jefe de Soporte Tecnico y mantenimiento) o el responsable de esta etapa del proyecto.";

const MENSAJE_FECHA_PASADA =
  "No se asigna una tarea a un operario con fecha de fin anterior a hoy: pon una fecha de fin desde hoy.";

const MENSAJE_SIN_PANEL =
  "El panel de Producción lo ven los supervisores de producción, Calidad y el responsable de cada etapa (solo la suya).";

const SUPERVISORES_NORMALIZADOS = SUPERVISORES_PRODUCCION.map(normalizarCargo);

// usuario: quien asigna (con su cargo). esResponsableDeEtapa: si es responsable de la etapa
// de la actividad en ese proyecto.
function puedeAsignarOperario(usuario, { esResponsableDeEtapa }) {
  if (!usuario) return false;
  return tienePermiso(usuario, PERMISO_ASIGNAR) || Boolean(esResponsableDeEtapa);
}

// Supervisor por su cargo (para los avisos).
function esSupervisor(usuario) {
  return (
    Boolean(usuario) &&
    usuario.activo !== 0 &&
    usuario.activo !== false &&
    SUPERVISORES_NORMALIZADOS.includes(normalizarCargo(usuario.cargo))
  );
}

// Ids de los supervisores activos entre `usuarios`.
function idsSupervisores(usuarios) {
  return (usuarios || []).filter(esSupervisor).map((u) => Number(u.id));
}

// "completo", "etapas" o null. esResponsableDeEtapa: si es responsable de alguna etapa de un
// proyecto activo.
function alcanceProduccion(usuario, { esResponsableDeEtapa = false } = {}) {
  if (!usuario || esOperario(usuario)) return null;
  if (tienePermiso(usuario, PERMISO_PANEL)) return "completo";
  return esResponsableDeEtapa ? "etapas" : null;
}

// fechaFin y hoy como 'AAAA-MM-DD'. Sin fecha de fin no hay nada que revisar.
function fechaFinPermitida(fechaFin, hoy) {
  return !fechaFin || String(fechaFin).slice(0, 10) >= hoy;
}

// Ids a los que se avisa una solicitud de un operario (atraso, corrección de tiempo o no
// disponibilidad, Fase 8a-3): los supervisores por su cargo, los responsables de la etapa y, si
// se piden, otros cargos (Talento Humano y SST para la no disponibilidad). Sin repetir y sin quien
// la hizo.
function destinatariosSolicitud({
  usuarios = [],
  responsablesEtapa = [],
  cargosExtra = [],
  excluir,
}) {
  const extra = cargosExtra.map(normalizarCargo);
  const porCargo = (usuarios || [])
    .filter(
      (u) =>
        esSupervisor(u) ||
        (u.activo !== 0 && u.activo !== false && extra.includes(normalizarCargo(u.cargo)))
    )
    .map((u) => Number(u.id));
  const ids = new Set([...porCargo, ...responsablesEtapa.map(Number)].filter(Boolean));
  ids.delete(Number(excluir));
  return [...ids];
}

// A dónde lleva el aviso de una actividad: el operario la abre en su módulo; los demás, en la
// ficha del proyecto.
function enlaceActividad(actividad, responsable) {
  return esOperario(responsable)
    ? `#/produccion/tarea/${actividad.id}`
    : `#/proyectos/${actividad.proyecto_id}/actividades/${actividad.id}`;
}

module.exports = {
  PERMISO_ASIGNAR,
  PERMISO_PANEL,
  MENSAJE_SIN_PERMISO,
  MENSAJE_FECHA_PASADA,
  MENSAJE_SIN_PANEL,
  puedeAsignarOperario,
  esSupervisor,
  idsSupervisores,
  destinatariosSolicitud,
  alcanceProduccion,
  fechaFinPermitida,
  enlaceActividad,
};
