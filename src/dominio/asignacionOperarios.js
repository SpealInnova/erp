// Quién pone a un operario como responsable de una actividad (Fase 8a, decisión del usuario
// del 2026-12-28): el Director de Operaciones en cualquier etapa (permiso asignar_operarios),
// el responsable de esa etapa en ese proyecto (proyecto_fase_responsables) y, como siempre,
// admin y Gerente General. Asignar a quien no es operario sigue igual que antes.
const { tienePermiso } = require("./permisos");
const { esOperario } = require("./operarios");

const PERMISO_ASIGNAR = "asignar_operarios";

const MENSAJE_SIN_PERMISO =
  "Asignar una actividad a un operario lo hace el Director de Operaciones o el responsable de esta etapa del proyecto.";

// usuario: quien asigna (con su cargo). esResponsableDeEtapa: si es responsable de la etapa
// de la actividad en ese proyecto.
function puedeAsignarOperario(usuario, { esResponsableDeEtapa }) {
  if (!usuario) return false;
  return tienePermiso(usuario, PERMISO_ASIGNAR) || Boolean(esResponsableDeEtapa);
}

// A dónde lleva el aviso de una actividad: el operario la abre en su módulo; los demás, en la
// ficha del proyecto.
function enlaceActividad(actividad, responsable) {
  return esOperario(responsable)
    ? `#/produccion/tarea/${actividad.id}`
    : `#/proyectos/${actividad.proyecto_id}/actividades/${actividad.id}`;
}

module.exports = { PERMISO_ASIGNAR, MENSAJE_SIN_PERMISO, puedeAsignarOperario, enlaceActividad };
