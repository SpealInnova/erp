// Configuración del módulo lógico del equipo (FO-ID-001, hoja "Configuración módulo"; Fase 6d,
// decisiones del 2026-12-10). Una por expediente (configuraciones_modulo_logico).
//
// Qué pide la liberación: decir si el equipo lleva módulo lógico ("aplica"). Si lleva, todos
// sus datos, el programa respaldado (con su ubicación), el control de acceso a cambios (si lo
// hay, con su método), la prueba de secuencia hecha (con su registro) y el resultado de la
// prueba funcional conforme. El FO-ID-001 pide en la liberación la "configuración respaldada y
// probada".
//
// Fase 6e (decisiones del 2026-12-12): si lleva módulo lógico, pide además las 6 pruebas de
// funciones del formato con su resultado obtenido y "Cumple: Sí" (pruebas_modulo_logico) y la
// aprobación del Director de Operaciones y Producción (permiso aprobar_modulo_logico, distinto
// de quien registró la configuración). Cambiar la configuración o las pruebas borra la
// aprobación.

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

// Pruebas de funciones del FO-ID-001: el método y el resultado esperado son los del formato.
const PRUEBAS = [
  {
    clave: "arranque",
    funcion: "Arranque controlado",
    metodo: "Simulación / operación real",
    esperado: "Secuencia de arranque segura",
  },
  {
    clave: "ciclo_psa",
    funcion: "Ciclo PSA",
    metodo: "Prueba funcional",
    esperado: "Ciclos de válvulas conforme al diseño",
  },
  {
    clave: "parada",
    funcion: "Parada normal",
    metodo: "Operación controlada",
    esperado: "Parada sin condición insegura",
  },
  {
    clave: "falla_alimentacion",
    funcion: "Respuesta ante falla de alimentación",
    metodo: "Simulación controlada",
    esperado: "Estado seguro definido",
  },
  {
    clave: "alarmas",
    funcion: "Alarmas / señales",
    metodo: "Simulación de condición",
    esperado: "Activación según criterio",
  },
  {
    clave: "recuperacion",
    funcion: "Recuperación posterior a falla",
    metodo: "Prueba funcional",
    esperado: "Reinicio bajo condición segura",
  },
];
const CLAVES_PRUEBAS = PRUEBAS.map((p) => p.clave);
const APROBACION = {
  campo: "aprobacion",
  etiqueta: "Aprobación del Director de Operaciones y Producción",
};

const CAMPOS = [
  "aplica",
  ...DATOS.map(([campo]) => campo),
  ...CON_DETALLE.flatMap(([campo, , detalle]) => [campo, detalle]),
  "resultado",
];

function vacio(valor) {
  return valor === null || valor === undefined || String(valor).trim() === "";
}

// Lo que falta de las pruebas de funciones (filas de pruebas_modulo_logico).
function faltanPruebas(pruebas) {
  const porFuncion = new Map(pruebas.map((p) => [p.funcion, p]));
  const faltan = [];
  PRUEBAS.forEach(({ clave, funcion }) => {
    const prueba = porFuncion.get(clave) || {};
    const campo = `prueba_${clave}`;
    if (vacio(prueba.resultado_obtenido)) {
      faltan.push({ campo, etiqueta: `Prueba «${funcion}»: resultado obtenido` });
    } else if (prueba.cumple !== "si") {
      faltan.push({ campo, etiqueta: `Prueba «${funcion}»: cumple Sí` });
    }
  });
  return faltan;
}

/**
 * config: la fila de configuraciones_modulo_logico (o null).
 * pruebas: filas de pruebas_modulo_logico ({ funcion, resultado_obtenido, cumple }).
 * Devuelve { ok, aplica, faltan: [{ campo, etiqueta }] }.
 */
function evaluar(config, pruebas = []) {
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
  faltan.push(...faltanPruebas(pruebas));
  if (!c.aprobado_por) faltan.push(APROBACION);
  return { ok: faltan.length === 0, aplica: "si", faltan };
}

// Lo que falta para que el Director lo apruebe: todo lo demás (solo si lleva módulo lógico).
function faltaParaAprobar(config, pruebas = []) {
  const { aplica, faltan } = evaluar(config, pruebas);
  if (aplica !== "si") {
    return [{ campo: "aplica", etiqueta: "Solo se aprueba un equipo que lleva módulo lógico" }];
  }
  return faltan.filter((f) => f.campo !== APROBACION.campo);
}

// Vacío = sin dato; solo las funciones que llegan.
function normalizarPruebas(pruebas = []) {
  return pruebas.map((p) => ({
    funcion: p.funcion,
    resultado_obtenido: vacio(p.resultado_obtenido) ? null : String(p.resultado_obtenido).trim(),
    cumple: p.cumple === "" || p.cumple === undefined ? null : p.cumple,
  }));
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

module.exports = {
  SI_NO,
  RESULTADOS,
  DATOS,
  CON_DETALLE,
  CAMPOS,
  PRUEBAS,
  CLAVES_PRUEBAS,
  APROBACION,
  evaluar,
  faltaParaAprobar,
  normalizar,
  normalizarPruebas,
};
