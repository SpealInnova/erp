// Novedades que reporta el operario en una tarea (Fase 8a): qué pasó, si detiene la tarea y a
// quién se avisa. Siempre a los supervisores de producción (desde la 8a-2, los 4 cargos de
// SUPERVISORES_PRODUCCION; antes, solo el Director de Operaciones) y al responsable de la etapa;
// además, a Calidad (Jefe SIG) si el material está no conforme o si es de seguridad.
const { normalizarCargo, SUPERVISORES_PRODUCCION } = require("./permisos");

const TIPOS_NOVEDAD = {
  falta_material: "Falta material",
  material_no_conforme: "Material dañado o no conforme",
  herramienta: "Herramienta o equipo",
  plano_instruccion: "Plano o instrucción",
  seguridad: "Seguridad",
  otra: "Otra",
};

const CARGO_PRODUCCION = "Director de Operaciones y Producción";
const CARGO_CALIDAD = "Jefe Sistema Integrado De Gestion";

const TIPOS_CON_CALIDAD = ["material_no_conforme", "seguridad"];

// Cargos a los que se avisa, según el tipo (los responsables de etapa se suman aparte).
function cargosAvisados(tipo) {
  return TIPOS_CON_CALIDAD.includes(tipo)
    ? [...SUPERVISORES_PRODUCCION, CARGO_CALIDAD]
    : [...SUPERVISORES_PRODUCCION];
}

// Ids a los que se avisa: los usuarios activos con esos cargos, los responsables de la etapa y
// el responsable del proyecto, sin repetir y sin quien la reportó.
function destinatariosNovedad({ tipo, usuarios = [], responsablesEtapa = [], reportadaPor }) {
  const cargos = cargosAvisados(tipo).map(normalizarCargo);
  const porCargo = usuarios
    .filter((u) => u.activo !== 0 && cargos.includes(normalizarCargo(u.cargo)))
    .map((u) => u.id);
  const ids = new Set([...porCargo, ...responsablesEtapa].filter(Boolean).map(Number));
  ids.delete(Number(reportadaPor));
  return [...ids];
}

module.exports = {
  TIPOS_NOVEDAD,
  CARGO_PRODUCCION,
  CARGO_CALIDAD,
  cargosAvisados,
  destinatariosNovedad,
};
