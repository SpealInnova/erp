// Configuración del módulo lógico del equipo (FO-ID-001, hoja "Configuración módulo"; Fase 6d,
// decisiones del 2026-12-10). Una por expediente (configuraciones_modulo_logico).
//
// Qué pide la liberación: decir si el equipo lleva módulo lógico ("aplica"). Si lleva, todos
// sus datos, el programa respaldado (con su ubicación), el control de acceso a cambios (si lo
// hay, con su método), la prueba de secuencia hecha (con su registro) y el resultado de la
// prueba funcional conforme. El FO-ID-001 pide en la liberación la "configuración respaldada y
// probada".

const SI_NO = ["si", "no"];
const RESULTADOS = ["conforme", "no_conforme"];

// [campo, etiqueta del formato]
const DATOS = [
  ["marca_modelo", "Marca / modelo del módulo lógico"],
  ["version_hardware", "Versión de hardware"],
  ["version_software", "Versión del software de programación"],
  ["archivo_programa", "Archivo de programa / configuración"],
  ["version_programa", "Código o versión interna del programa"],
  ["responsable_id", "Responsable de programación / configuración"],
  ["fecha_carga", "Fecha de carga al equipo"],
];

// Respuesta Sí/No con su detalle: [campo, etiqueta, detalle, etiqueta del detalle, exige "si"].
const CON_DETALLE = [
  ["respaldo", "Respaldo del programa", "respaldo_ubicacion", "Ubicación del respaldo", true],
  [
    "control_acceso",
    "Control de acceso a cambios",
    "control_acceso_metodo",
    "Método de control de acceso",
    false,
  ],
  [
    "prueba_secuencia",
    "Prueba de secuencia lógica",
    "prueba_registro",
    "Registro de la prueba de secuencia",
    true,
  ],
];

const CAMPOS = [
  "aplica",
  ...DATOS.map(([campo]) => campo),
  ...CON_DETALLE.flatMap(([campo, , detalle]) => [campo, detalle]),
  "resultado",
];

function vacio(valor) {
  return valor === null || valor === undefined || String(valor).trim() === "";
}

/**
 * config: la fila de configuraciones_modulo_logico (o null).
 * Devuelve { ok, aplica, faltan: [{ campo, etiqueta }] }.
 */
function evaluar(config) {
  const c = config || {};
  if (c.aplica === "no") return { ok: true, aplica: "no", faltan: [] };
  if (c.aplica !== "si") {
    return {
      ok: false,
      aplica: null,
      faltan: [{ campo: "aplica", etiqueta: "Indicar si el equipo lleva módulo lógico" }],
    };
  }
  const faltan = DATOS.filter(([campo]) => vacio(c[campo])).map(([campo, etiqueta]) => ({
    campo,
    etiqueta,
  }));
  CON_DETALLE.forEach(([campo, etiqueta, detalle, etiquetaDetalle, exigeSi]) => {
    if (vacio(c[campo])) faltan.push({ campo, etiqueta });
    else if (exigeSi && c[campo] !== "si") faltan.push({ campo, etiqueta: `${etiqueta}: Sí` });
    else if (c[campo] === "si" && vacio(c[detalle])) {
      faltan.push({ campo: detalle, etiqueta: etiquetaDetalle });
    }
  });
  if (c.resultado !== "conforme") {
    faltan.push({ campo: "resultado", etiqueta: "Resultado de la prueba funcional: conforme" });
  }
  return { ok: faltan.length === 0, aplica: "si", faltan };
}

// Vacío = sin dato. El detalle de una respuesta que no es "Sí" no se guarda.
function normalizar(datos) {
  const limpio = {};
  for (const campo of CAMPOS) {
    if (!(campo in datos)) continue;
    const valor = datos[campo];
    limpio[campo] = valor === "" || valor === undefined ? null : valor;
  }
  CON_DETALLE.forEach(([campo, , detalle]) => {
    if (campo in limpio && limpio[campo] !== "si") limpio[detalle] = null;
  });
  return limpio;
}

module.exports = { SI_NO, RESULTADOS, DATOS, CON_DETALLE, CAMPOS, evaluar, normalizar };
