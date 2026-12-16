// Falla evaluada (Fase 7b, fila 6.5 de la retroalimentación de Calidad; decisiones del usuario
// del 2026-12-16). Única fuente de las reglas:
//  - una falla en campo se evalúa técnicamente antes de decidir si va a diseño: causa y
//    análisis, con el permiso evaluar_falla (Jefe de Soporte Técnico y Jefe de I+D+i);
//  - solo la causa "diseño" lleva la falla al expediente del modelo (afecta_diseno se calcula
//    de la causa; ya no se marca a mano);
//  - mientras no exista el cambio de diseño, la evaluación se corrige; con el cambio creado, la
//    causa "diseño" ya no se quita (409): el cambio se decide en el expediente.
// Los reportes anteriores quedan como están (el auditor muestra en D20 los llevados a diseño
// sin evaluación).
const { ErrorFallaYaEnDiseno, ErrorFallaSinDatos } = require("./erroresComercialEntrega");

const PERMISO_EVALUAR = "evaluar_falla";
const CAUSA_DISENO = "diseno";
const CAUSAS_FALLA = [
  { clave: "diseno", texto: "Diseño" },
  { clave: "fabricacion", texto: "Fabricación" },
  { clave: "instalacion", texto: "Instalación" },
  { clave: "operacion", texto: "Operación" },
  { clave: "desgaste", texto: "Desgaste" },
  { clave: "componente_proveedor", texto: "Componente o proveedor" },
  { clave: "otra", texto: "Otra" },
];

const vacio = (v) => v === null || v === undefined || String(v).trim() === "";

const afectaDiseno = (causa) => causa === CAUSA_DISENO;

function textoCausa(causa) {
  return CAUSAS_FALLA.find((c) => c.clave === causa)?.texto || null;
}

// Se evalúa lo que se encontró: sin hallazgos no hay falla que evaluar (400).
function exigirEvaluable(reporte) {
  if (vacio(reporte.hallazgos)) {
    throw new ErrorFallaSinDatos(
      `Escribe los hallazgos del reporte ${reporte.numero_reporte} antes de evaluar la falla.`
    );
  }
}

// Con el cambio de diseño ya creado, la causa sigue siendo "diseño".
function exigirCausaCambiable(cambio, causa) {
  if (cambio && !afectaDiseno(causa)) throw new ErrorFallaYaEnDiseno(cambio);
}

module.exports = {
  PERMISO_EVALUAR,
  CAUSA_DISENO,
  CAUSAS_FALLA,
  CLAVES_CAUSAS: CAUSAS_FALLA.map((c) => c.clave),
  afectaDiseno,
  textoCausa,
  exigirEvaluable,
  exigirCausaCambiable,
};
