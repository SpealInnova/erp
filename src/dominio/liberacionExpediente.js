// Qué falta para liberar un expediente de diseño (FO-ID-001): puntos del
// control de diseño y datos de cada registro, cómo afecta que falten, qué hace
// el ERP al completarlos y a quién afecta. Es la única fuente de la regla: la
// usan el bloqueo al aprobar, la lista, la ficha y el Resumen de Diseño (el
// front solo pinta lo que llega).
//
// "alCompletar" solo dice lo que el ERP hace de verdad; si no pasa nada
// automático, queda vacío.
const { ESTADOS } = require("./estadoExpedienteDiseno");
const { evaluarGestion } = require("./gestionRiesgos");
const moduloLogico = require("./moduloLogico");
const { identificacionDiseno } = require("./trazabilidadDiseno");

// Listas que no son pasos de registros: la gestión de riesgos (Fase 6a, planes_gestion_riesgos
// y preliberacion_criterios) y el módulo lógico (Fase 6d, configuraciones_modulo_logico).
const LISTAS_EXTRA = ["planes", "criterios", "modulos", "pruebas_modulo"];

const NIVEL_RIESGO_ALTO = 10; // severidad × probabilidad (1 a 5 cada una)

const RESPONSABLE = "Responsable de diseño";
const CALIDAD = "Calidad";
const COMPRAS = "Compras";
const PRODUCCION = "Producción";
const SERVICIO = "Servicio técnico";
const CLIENTE = "Cliente";

const SUSTENTO = "Lo pide el FO-ID-001: sin él no se sustenta que el requisito se cumple.";
const VERSION = "No se sabe cuál versión es la vigente (FO-ID-001, Salidas).";
const HALLAZGOS = "Los hallazgos sin resolver llegan a fabricación.";
const SIN_NIVEL = "No hay nivel de riesgo (FO-ID-009).";
const DEMOSTRAR = "No se demuestra que la salida cumple su requisito (FO-ID-001, Verificación).";
const PROBAR = "No se prueba que el equipo sirva para el uso del cliente (FO-ID-001, Validación).";
const ENTREGAR = "Las áreas no reciben los documentos para fabricar (FO-ID-001, Transferencia).";
const PLANIFICAR = "El diseño no tiene su planificación documentada (FO-ID-001, Planificación).";

// En el orden del control de diseño. "uno"/"varios" nombran los registros.
const PASOS = [
  {
    clave: "requisitos",
    titulo: "Requisitos de entrada",
    uno: "requisito",
    varios: "requisitos",
    punto: {
      campo: "requisito",
      efecto: "No hay contra qué verificar el diseño (FO-ID-001, Entradas).",
      alCompletar: "Cada requisito aparece en la lista de Verificaciones.",
      afecta: [RESPONSABLE, CALIDAD],
    },
    datos: [
      { campo: "fuente", etiqueta: "Fuente", efecto: SUSTENTO, afecta: [RESPONSABLE, CALIDAD] },
      {
        campo: "criterio_aceptacion",
        etiqueta: "Criterio de aceptación",
        efecto: "No se sabe cuándo el requisito cumple (FO-ID-001, Entradas).",
        alCompletar: "Se trae solo a la verificación nueva de ese requisito.",
        afecta: [RESPONSABLE, CALIDAD],
      },
      {
        campo: "evidencia",
        etiqueta: "Evidencia",
        efecto: SUSTENTO,
        afecta: [RESPONSABLE, CALIDAD],
      },
      { campo: "cumple", etiqueta: "Cumple", efecto: SUSTENTO, afecta: [RESPONSABLE, CALIDAD] },
    ],
  },
  {
    clave: "salidas",
    titulo: "Salidas de diseño",
    uno: "salida",
    varios: "salidas",
    punto: {
      campo: "estado",
      efecto: "Compras y Producción quedan sin planos ni BOM aprobados (FO-ID-001, Salidas).",
      alCompletar: "Compras puede requisitar con la BOM aprobada (la requisición no se crea sola).",
      afecta: [COMPRAS, PRODUCCION],
    },
    datos: [
      {
        campo: "codigo_version",
        etiqueta: "Código / versión",
        efecto: VERSION,
        afecta: [COMPRAS, PRODUCCION],
      },
      { campo: "fecha", etiqueta: "Fecha", efecto: VERSION, afecta: [COMPRAS, PRODUCCION] },
    ],
  },
  {
    clave: "revisiones",
    titulo: "Revisiones de diseño",
    uno: "revisión",
    varios: "revisiones",
    punto: { campo: "cierre", efecto: HALLAZGOS, afecta: [RESPONSABLE, PRODUCCION] },
    datos: [
      {
        campo: "fecha",
        etiqueta: "Fecha",
        efecto: "No se sabe cuándo se revisó el diseño (FO-ID-001, Revisión).",
        afecta: [RESPONSABLE, CALIDAD],
      },
      {
        campo: "hallazgos",
        etiqueta: "Hallazgos",
        efecto: "No queda registro de lo que encontró la revisión (FO-ID-001, Revisión).",
        afecta: [RESPONSABLE, PRODUCCION],
      },
      {
        campo: "acciones",
        etiqueta: "Acciones",
        efecto: HALLAZGOS,
        afecta: [RESPONSABLE, PRODUCCION],
      },
    ],
  },
  {
    clave: "riesgos",
    titulo: "Riesgos de diseño",
    uno: "riesgo",
    varios: "riesgos",
    punto: {
      campo: "peligro",
      efecto: "El equipo queda sin gestión de riesgos (FO-ID-009 y FO-ID-010).",
      afecta: [CALIDAD, SERVICIO, CLIENTE],
    },
    datos: [
      {
        campo: "severidad",
        etiqueta: "Severidad",
        efecto: SIN_NIVEL,
        alCompletar: "Con la probabilidad se calcula el nivel de riesgo.",
        afecta: [CALIDAD],
      },
      {
        campo: "probabilidad",
        etiqueta: "Probabilidad",
        efecto: SIN_NIVEL,
        alCompletar:
          "Con la severidad se calcula el nivel; 10 o más cuenta como riesgo alto en el Resumen de Diseño.",
        afecta: [CALIDAD],
      },
      {
        campo: "control",
        etiqueta: "Control",
        efecto: "El riesgo queda sin tratar (FO-ID-010).",
        afecta: [PRODUCCION, SERVICIO],
      },
      // Fase 6a (FO-ID-001, Riesgos; FO-ID-010). "Aceptable: No" es un dato completo, pero la
      // gestión de riesgos no se aprueba con riesgos no aceptables.
      {
        campo: "verificacion_control",
        etiqueta: "Verificación del control",
        efecto: "No se demuestra que el control funciona (FO-ID-010).",
        afecta: [CALIDAD],
      },
      {
        campo: "aceptable",
        etiqueta: "Aceptable",
        efecto: "No se sabe si el riesgo que queda es aceptable (FO-ID-010, riesgo residual).",
        afecta: [CALIDAD, CLIENTE],
      },
    ],
  },
  {
    clave: "verificaciones",
    titulo: "Verificaciones",
    uno: "verificación",
    varios: "verificaciones",
    punto: {
      campo: "resultado",
      efecto: DEMOSTRAR,
      alCompletar: "Con resultado conforme, su requisito cuenta como verificado.",
      afecta: [CALIDAD, CLIENTE],
    },
    datos: [
      // Fase 3b: la verificación se liga al requisito por su id. Las anteriores cuyo nombre no
      // coincidió con ningún requisito quedan "por revisar" hasta elegirlo.
      {
        campo: "requisito_id",
        etiqueta: "Requisito por revisar",
        efecto: "La verificación no cuenta para ningún requisito hasta elegirlo de la lista.",
        afecta: [CALIDAD, CLIENTE],
      },
      { campo: "metodo", etiqueta: "Método", efecto: DEMOSTRAR, afecta: [CALIDAD, CLIENTE] },
      { campo: "criterio", etiqueta: "Criterio", efecto: DEMOSTRAR, afecta: [CALIDAD, CLIENTE] },
      { campo: "evidencia", etiqueta: "Evidencia", efecto: DEMOSTRAR, afecta: [CALIDAD, CLIENTE] },
      // Fase 6d (FO-ID-001, Verificación). La salida relacionada es opcional.
      {
        campo: "responsable_id",
        etiqueta: "Responsable",
        efecto: "No se sabe quién verificó (FO-ID-001, Verificación).",
        afecta: [CALIDAD],
      },
      {
        campo: "fecha",
        etiqueta: "Fecha",
        efecto: "No se sabe cuándo se verificó (FO-ID-001, Verificación).",
        afecta: [CALIDAD],
      },
    ],
  },
  {
    clave: "validaciones",
    titulo: "Validaciones",
    uno: "validación",
    varios: "validaciones",
    punto: { campo: "resultado", efecto: PROBAR, afecta: [CALIDAD, CLIENTE] },
    datos: [
      { campo: "metodo", etiqueta: "Método", efecto: PROBAR, afecta: [CALIDAD, CLIENTE] },
      {
        campo: "condicion_prueba",
        etiqueta: "Condición de prueba",
        efecto: PROBAR,
        afecta: [CALIDAD, CLIENTE],
      },
      // Fase 6d (FO-ID-001, Validación).
      {
        campo: "criterio_aceptacion",
        etiqueta: "Criterio de aceptación",
        efecto: "No se sabe cuándo la validación es conforme (FO-ID-001, Validación).",
        afecta: [CALIDAD, CLIENTE],
      },
      { campo: "evidencia", etiqueta: "Evidencia", efecto: PROBAR, afecta: [CALIDAD, CLIENTE] },
      {
        campo: "responsable_id",
        etiqueta: "Responsable",
        efecto: "No se sabe quién validó (FO-ID-001, Validación).",
        afecta: [CALIDAD],
      },
      {
        campo: "fecha",
        etiqueta: "Fecha",
        efecto: "No se sabe cuándo se validó (FO-ID-001, Validación).",
        afecta: [CALIDAD],
      },
    ],
  },
  {
    clave: "cambios",
    titulo: "Cambios de diseño",
    uno: "cambio",
    varios: "cambios",
    punto: {
      campo: "estado",
      efecto: "El diseño queda en duda: el FO-ID-001 pide los cambios cerrados para liberar.",
      alCompletar:
        'Al decidirlo sale de "por decidir" en Inicio, el Resumen de Diseño y el Tablero gerencial.',
      afecta: ["Director de Operaciones o Jefe de I+D+i", RESPONSABLE],
    },
    datos: [],
  },
  {
    clave: "transferencias",
    titulo: "Transferencias",
    uno: "transferencia",
    varios: "transferencias",
    punto: {
      campo: "elemento_transferido",
      efecto: ENTREGAR,
      afecta: [PRODUCCION, COMPRAS, CALIDAD],
    },
    datos: [
      // Fase 3b: el área sale de la lista (area). Una anterior con otro texto
      // (area_receptora) queda "por revisar" hasta elegirla.
      {
        campo: "area",
        etiqueta: "Área receptora",
        efecto: ENTREGAR,
        afecta: [PRODUCCION, COMPRAS, CALIDAD],
      },
      {
        campo: "fecha",
        etiqueta: "Fecha",
        efecto: "No se sabe desde cuándo el área tiene el documento (FO-ID-001, Transferencia).",
        afecta: [PRODUCCION, COMPRAS, CALIDAD],
      },
      {
        campo: "cumple",
        etiqueta: "Cumple",
        efecto: "No se sabe si el área lo recibió conforme (FO-ID-001, Transferencia).",
        afecta: [PRODUCCION, COMPRAS, CALIDAD],
      },
    ],
  },
];

// Datos del encabezado (paso "equipo", que se llama "Datos del modelo"). Desde la Fase 3a el
// expediente es de un modelo: los seriales viven en el registro de equipos de cada proyecto.
const EQUIPO = {
  clave: "equipo",
  titulo: "Datos del modelo",
  datos: [
    // Fase 7b (fila 4.2): el diseño se identifica por código, modelo y versión.
    {
      campo: "codigo_diseno",
      etiqueta: "Código del diseño",
      efecto:
        "El diseño se identifica solo por su nombre: no se distingue de otro parecido en los equipos, la BOM y las requisiciones (FO-ID-001, Identificación).",
      alCompletar:
        "Los equipos, la BOM y las requisiciones muestran el diseño como código · modelo · Rev. N.",
      afecta: [PRODUCCION, COMPRAS, SERVICIO],
    },
    {
      campo: "modelo",
      etiqueta: "Modelo",
      efecto:
        "El modelo no se puede agregar a otros proyectos y sus equipos quedan sin modelo en el registro.",
      alCompletar:
        "Los proyectos usan el expediente de este modelo sin rediseñarlo, y sus equipos se registran con él.",
      afecta: [SERVICIO, "Proyectos"],
    },
  ],
};

function vacio(valor) {
  return valor === null || valor === undefined || String(valor).trim() === "";
}

function normal(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}
const esConforme = (v) => ["conforme", "si", "ok", "cumple"].includes(normal(v));
const esNoConforme = (v) => ["no_conforme", "no conforme", "no cumple", "no"].includes(normal(v));
const esAprobada = (v) => ["aprobada", "aprobado"].includes(normal(v));
const ids = (lista) => lista.map((x) => x.id);

// Punto de cada paso: { ok, texto, corto, registros }. "corto" es el del
// Resumen de Diseño; "registros", los que impiden cumplirlo.
const PUNTOS = {
  requisitos: ({ requisitos: r }) => ({
    ok: r.length > 0,
    texto: r.length ? `Requisitos de entrada (${r.length})` : "Registrar los requisitos de entrada",
    corto: "Requisitos de entrada",
  }),
  salidas: ({ salidas: s }) => {
    const sinAprobar = s.filter((x) => !esAprobada(x.estado));
    const aprobadas = s.length - sinAprobar.length;
    return {
      ok: s.length > 0 && sinAprobar.length === 0,
      texto: s.length
        ? `${aprobadas} de ${s.length} salidas aprobadas`
        : "Registrar las salidas de diseño",
      corto: s.length ? `Salidas aprobadas (${aprobadas}/${s.length})` : "Salidas de diseño",
      registros: ids(sinAprobar),
    };
  },
  revisiones: ({ revisiones: r }) => {
    const abiertas = r.filter((x) => x.cierre !== "si");
    const cerradas = r.length - abiertas.length;
    return {
      ok: r.length > 0 && abiertas.length === 0,
      texto: r.length
        ? `${cerradas} de ${r.length} revisiones cerradas`
        : "Hacer una revisión de diseño",
      corto: r.length ? `Revisiones cerradas (${cerradas}/${r.length})` : "Revisión de diseño",
      registros: ids(abiertas),
    };
  },
  riesgos: ({ riesgos: r }) => ({
    ok: r.length > 0,
    texto: r.length ? `Riesgos evaluados (${r.length})` : "Evaluar los riesgos",
    corto: "Evaluar riesgos",
  }),
  // Fase 3b: la verificación cuenta para el requisito al que está ligada (requisito_id), no
  // por el nombre.
  verificaciones: ({ requisitos: r, verificaciones: v }) => {
    const mismo = (a, b) => a !== null && a !== undefined && Number(a) === Number(b);
    const sinVerificar = r.filter(
      (req) => !v.some((x) => mismo(x.requisito_id, req.id) && esConforme(x.resultado))
    );
    const pendientes = sinVerificar.map((req) => req.id);
    const verificados = r.length - sinVerificar.length;
    return {
      ok: r.length > 0 && sinVerificar.length === 0,
      texto: r.length
        ? `${verificados} de ${r.length} requisitos verificados conformes`
        : "Verificar cada requisito",
      corto: r.length ? `Verificaciones (${verificados}/${r.length})` : "Verificaciones",
      registros: ids(v.filter((x) => pendientes.some((id) => mismo(x.requisito_id, id)))),
    };
  },
  validaciones: ({ validaciones: v }) => {
    const ok = v.some((x) => esConforme(x.resultado));
    return {
      ok,
      texto: ok ? "Validación conforme" : "Validar el diseño con una prueba conforme",
      corto: "Validación conforme",
      registros: ok ? [] : ids(v),
    };
  },
  cambios: ({ cambios }) => {
    const c = cambios.filter((x) => x.estado === "pendiente");
    const n = c.length;
    const texto = `${n} ${n === 1 ? "cambio de diseño sin decidir" : "cambios de diseño sin decidir"}`;
    return {
      ok: n === 0,
      texto: n ? texto : "Sin cambios de diseño pendientes",
      corto: `${n} ${n === 1 ? "cambio sin decidir" : "cambios sin decidir"}`,
      registros: ids(c),
    };
  },
  transferencias: ({ transferencias: t }) => ({
    ok: t.length > 0,
    texto: t.length
      ? `Transferencias registradas (${t.length})`
      : "Registrar la transferencia a producción",
    corto: "Transferencia a producción",
  }),
};

// "Criterio de aceptación: falta en 3 de 14 requisitos"
function etiquetaDato(paso, dato, faltan, total) {
  if (total === 1) return `${dato.etiqueta} (${paso.uno})`;
  return `${dato.etiqueta}: falta en ${faltan} de ${total} ${paso.varios}`;
}

function evaluarPaso(paso, listas) {
  const registros = listas[paso.clave];
  const punto = PUNTOS[paso.clave](listas);
  const faltantes = [];
  const base = { paso: paso.clave, titulo: paso.titulo };
  if (!punto.ok) {
    const { efecto, alCompletar = "", afecta, campo } = paso.punto;
    faltantes.push({
      ...base,
      campo,
      etiqueta: punto.texto,
      efecto,
      alCompletar,
      afecta,
      registros: punto.registros || [],
    });
  }
  let datosIncompletos = false;
  paso.datos.forEach((dato) => {
    const sinDato = registros.filter((r) => vacio(r[dato.campo]));
    if (sinDato.length === 0) return;
    datosIncompletos = true;
    faltantes.push({
      ...base,
      campo: dato.campo,
      etiqueta: etiquetaDato(paso, dato, sinDato.length, registros.length),
      efecto: dato.efecto,
      alCompletar: dato.alCompletar || "",
      afecta: dato.afecta,
      registros: ids(sinDato),
    });
  });
  return {
    clave: paso.clave,
    ok: punto.ok && !datosIncompletos,
    texto: punto.texto,
    total: registros.length,
    corto: punto.ok ? `Datos de ${paso.varios}` : punto.corto,
    faltantes,
  };
}

// Gestión de riesgos (Fase 6a): plan FO-ID-009 aprobado, los 13 criterios del FO-ID-010 y su
// resultado "aprobada". Las reglas son de dominio/gestionRiesgos.js; aquí solo se dice qué
// falta, cómo afecta y a quién.
const GESTION = { clave: "gestion_riesgos", titulo: "Gestión de riesgos" };
const DECIDE_DISENO = "Director de Operaciones o Jefe de I+D+i";

function evaluarGestionRiesgos(expediente, { planes, criterios, riesgos }) {
  const plan = planes[0] || null;
  const evaluacion = evaluarGestion({ plan, riesgos, marcados: criterios });
  const faltantes = [];
  const falta = (campo, etiqueta, efecto, afecta, alCompletar = "") =>
    faltantes.push({
      paso: GESTION.clave,
      titulo: GESTION.titulo,
      campo,
      etiqueta,
      efecto,
      alCompletar,
      afecta,
      registros: [],
    });
  if (!plan || !plan.aprobado_en) {
    falta(
      "plan",
      plan
        ? "Aprobar el plan de gestión de riesgos (FO-ID-009)"
        : "Registrar el plan de gestión de riesgos (FO-ID-009)",
      "No hay un plan aprobado que diga cómo se evalúan y aceptan los riesgos (FO-ID-009).",
      [RESPONSABLE, CALIDAD]
    );
  }
  const sinCumplir = evaluacion.total - evaluacion.cumplidos;
  if (sinCumplir) {
    falta(
      "criterios",
      `Lista pre-liberación: ${sinCumplir} de ${evaluacion.total} criterios sin cumplir`,
      "No se demuestra que los riesgos están controlados antes de liberar (FO-ID-010).",
      [CALIDAD, CLIENTE]
    );
  }
  if (expediente.resultado_preliberacion !== "aprobada") {
    falta(
      "resultado_preliberacion",
      "Resultado de la lista pre-liberación: gestión de riesgos aprobada",
      "La gestión de riesgos no está aprobada (FO-ID-010, Resultado).",
      [DECIDE_DISENO]
    );
  }
  const ok = faltantes.length === 0;
  return {
    clave: GESTION.clave,
    ok,
    texto: ok
      ? "Gestión de riesgos aprobada"
      : `${evaluacion.cumplidos} de ${evaluacion.total} criterios del FO-ID-010`,
    total: evaluacion.cumplidos,
    corto: `Gestión de riesgos (${evaluacion.cumplidos}/${evaluacion.total})`,
    faltantes,
  };
}

// Planificación (Fase 6d, FO-ID-001, hoja Planificación): datos del expediente. Los 4 textos
// llegan con los del formato al crearlo (dominio/plantillaFoId001.js).
const PLANIFICACION = {
  clave: "planificacion",
  titulo: "Planificación",
  datos: [
    {
      campo: "responsable_planificacion_id",
      etiqueta: "Responsable de planificación",
      efecto: "No se sabe quién planifica el diseño (FO-ID-001, Planificación).",
      afecta: [RESPONSABLE],
    },
    {
      campo: "fecha_inicio_documentacion",
      etiqueta: "Fecha de inicio de la documentación",
      efecto: "No se sabe desde cuándo se documenta el diseño (FO-ID-001, Planificación).",
      afecta: [RESPONSABLE, CALIDAD],
    },
    { campo: "motivo_documentacion", etiqueta: "Motivo de documentación" },
    { campo: "etapas_aplicables", etiqueta: "Etapas aplicables" },
    { campo: "recursos_requeridos", etiqueta: "Recursos requeridos" },
    { campo: "criterios_aceptacion_generales", etiqueta: "Criterios de aceptación generales" },
  ].map((d) => ({ efecto: PLANIFICAR, afecta: [RESPONSABLE, CALIDAD], ...d })),
};

function evaluarPlanificacion(expediente) {
  const sinDato = PLANIFICACION.datos.filter((d) => vacio(expediente[d.campo]));
  const llenos = PLANIFICACION.datos.length - sinDato.length;
  return {
    clave: PLANIFICACION.clave,
    ok: sinDato.length === 0,
    texto: sinDato.length
      ? `${llenos} de ${PLANIFICACION.datos.length} datos de la planificación`
      : "Planificación completa",
    total: llenos,
    corto: "Planificación",
    faltantes: sinDato.map((d) => ({
      paso: PLANIFICACION.clave,
      titulo: PLANIFICACION.titulo,
      campo: d.campo,
      etiqueta: d.etiqueta,
      efecto: d.efecto,
      alCompletar: "",
      afecta: d.afecta,
      registros: [],
    })),
  };
}

// Módulo lógico (Fase 6d, FO-ID-001, hoja Configuración módulo): las reglas son de
// dominio/moduloLogico.js; aquí solo se dice qué falta, cómo afecta y a quién.
const MODULO = { clave: "modulo_logico", titulo: "Módulo lógico" };

function efectoModulo(campo) {
  if (campo === "aplica") {
    return "No se sabe si el equipo lleva módulo lógico (FO-ID-001, Configuración módulo).";
  }
  if (campo === moduloLogico.APROBACION.campo) {
    return "La configuración del módulo lógico no tiene la aprobación del Director de Operaciones y Producción (FO-ID-001, Configuración módulo).";
  }
  return "La configuración del módulo lógico no queda respaldada y probada (FO-ID-001, Configuración módulo).";
}

function evaluarModuloLogico({ modulos, pruebas_modulo: pruebas = [] }) {
  const config = modulos[0] || null;
  const { ok, aplica, faltan } = moduloLogico.evaluar(config, pruebas);
  let texto = "Módulo lógico respaldado y probado";
  if (aplica === "no") texto = "El equipo no lleva módulo lógico";
  else if (!aplica) texto = "Indicar si el equipo lleva módulo lógico";
  else if (!ok) texto = `Módulo lógico: faltan ${faltan.length} datos`;
  return {
    clave: MODULO.clave,
    ok,
    texto,
    total: config ? 1 : 0,
    corto: "Módulo lógico",
    faltantes: faltan.map(({ campo, etiqueta }) => ({
      paso: MODULO.clave,
      titulo: MODULO.titulo,
      campo,
      etiqueta,
      efecto: efectoModulo(campo),
      alCompletar: "",
      afecta: [RESPONSABLE, PRODUCCION, SERVICIO],
      registros: [],
    })),
  };
}

function evaluarEquipo(expediente) {
  const sinDato = EQUIPO.datos.filter((d) => vacio(expediente[d.campo]));
  return {
    clave: EQUIPO.clave,
    ok: sinDato.length === 0,
    texto: sinDato.length
      ? `Completar ${sinDato.map((d) => d.etiqueta.toLowerCase()).join(" y ")}`
      : identificacionDiseno(expediente),
    total: 1,
    corto: sinDato.map((d) => d.etiqueta).join(" y "),
    faltantes: sinDato.map((d) => ({
      paso: EQUIPO.clave,
      titulo: EQUIPO.titulo,
      campo: d.campo,
      etiqueta: d.etiqueta,
      efecto: d.efecto,
      alCompletar: d.alCompletar,
      afecta: d.afecta,
      registros: [],
    })),
  };
}

/**
 * listas: registros de cada paso (de uno o de varios expedientes, con
 * expediente_id), más planes y criterios de la gestión de riesgos (Fase 6a) y la
 * configuración del módulo lógico (modulos, Fase 6d) con sus pruebas de funciones
 * (pruebas_modulo, Fase 6e). El expediente trae
 * resultado_preliberacion y los datos de la planificación.
 * Los faltantes solo se exigen mientras el expediente está pendiente.
 */
function evaluarExpediente(expediente, listas) {
  const propias = {};
  [...PASOS.map((p) => p.clave), ...LISTAS_EXTRA].forEach((clave) => {
    propias[clave] = (listas[clave] || []).filter((x) => x.expediente_id === expediente.id);
  });
  // En el orden del expediente guiado: la planificación primero, la gestión de riesgos
  // después de los riesgos y el módulo lógico después de las validaciones.
  const despues = {
    riesgos: () => evaluarGestionRiesgos(expediente, propias),
    validaciones: () => evaluarModuloLogico(propias),
  };
  const evaluados = [
    evaluarPlanificacion(expediente),
    ...PASOS.flatMap((p) => [
      evaluarPaso(p, propias),
      ...(despues[p.clave] ? [despues[p.clave]()] : []),
    ]),
    evaluarEquipo(expediente),
  ];
  const pendiente = expediente.estado_liberacion === ESTADOS.PENDIENTE;
  const riesgosAltos = propias.riesgos.filter(
    (r) =>
      (parseInt(r.severidad, 10) || 0) * (parseInt(r.probabilidad, 10) || 0) >= NIVEL_RIESGO_ALTO
  ).length;
  return {
    pasos: evaluados.map(({ clave, ok, texto, total }) => ({ clave, ok, texto, total })),
    pasos_listos: evaluados.filter((p) => p.ok).length,
    pasos_total: evaluados.length,
    faltan: evaluados.filter((p) => !p.ok).map((p) => p.corto),
    faltantes: pendiente ? evaluados.flatMap((p) => p.faltantes) : [],
    riesgos_altos: riesgosAltos,
    incumplimientos_criticos: incumplimientosCriticos(expediente, listas),
    cambios_pendientes: propias.cambios.filter((c) => c.estado === "pendiente").length,
  };
}

// Fase 7b (fila 4.7): incumplimientos críticos. Con uno el expediente no se libera, ni con
// restricciones (sí se puede rechazar). Son hechos registrados, no datos que faltan: un riesgo
// no aceptable, una validación no conforme, el módulo lógico no conforme (o una prueba de
// función que no cumple) y el resultado del FO-ID-010 "no aprobada".
// Devuelve [{ clave, paso, etiqueta, registros }].
function incumplimientosCriticos(expediente, listas) {
  const propias = (clave) => (listas[clave] || []).filter((x) => x.expediente_id === expediente.id);
  const lista = [];
  const riesgos = propias("riesgos").filter((r) => r.aceptable === "no");
  if (riesgos.length) {
    lista.push({
      clave: "riesgo_no_aceptable",
      paso: "riesgos",
      etiqueta: `${riesgos.length} ${riesgos.length === 1 ? "riesgo no aceptable" : "riesgos no aceptables"}: ${riesgos.map((r) => r.peligro).join("; ")}`,
      registros: ids(riesgos),
    });
  }
  const validaciones = propias("validaciones").filter((v) => esNoConforme(v.resultado));
  if (validaciones.length) {
    lista.push({
      clave: "validacion_no_conforme",
      paso: "validaciones",
      etiqueta: `${validaciones.length} ${validaciones.length === 1 ? "validación no conforme" : "validaciones no conformes"}: ${validaciones.map((v) => v.aspecto_validado).join("; ")}`,
      registros: ids(validaciones),
    });
  }
  const config = propias("modulos")[0];
  if (config && config.aplica === "si") {
    const fallidas = propias("pruebas_modulo").filter((p) => p.cumple === "no");
    if (config.resultado === "no_conforme" || fallidas.length) {
      lista.push({
        clave: "modulo_no_conforme",
        paso: MODULO.clave,
        etiqueta: fallidas.length
          ? `Módulo lógico: ${fallidas.length} ${fallidas.length === 1 ? "prueba de función no cumple" : "pruebas de funciones no cumplen"}`
          : "Módulo lógico no conforme",
        registros: [],
      });
    }
  }
  if (expediente.resultado_preliberacion === "no_aprobada") {
    lista.push({
      clave: "preliberacion_no_aprobada",
      paso: GESTION.clave,
      etiqueta: "Resultado de la preliberación (FO-ID-010): no aprobada",
      registros: [],
    });
  }
  return lista;
}

// Campos que, al completarlos, cambian algo en el ERP: { paso, campo, texto }.
const EFECTOS_AL_COMPLETAR = [
  ...PASOS.flatMap(({ clave, punto, datos }) =>
    [punto, ...datos].map((d) => ({ paso: clave, campo: d.campo, texto: d.alCompletar }))
  ),
  ...EQUIPO.datos.map((d) => ({ paso: EQUIPO.clave, campo: d.campo, texto: d.alCompletar })),
].filter((e) => e.texto);

// "Requisitos de entrada (2), Datos del equipo (1)": cuántos datos por paso.
function resumirFaltantes(faltantes) {
  const porPaso = new Map();
  faltantes.forEach((f) => porPaso.set(f.titulo, (porPaso.get(f.titulo) || 0) + 1));
  return [...porPaso].map(([titulo, n]) => `${titulo} (${n})`).join(", ");
}

module.exports = {
  evaluarExpediente,
  incumplimientosCriticos,
  resumirFaltantes,
  EFECTOS_AL_COMPLETAR,
  normal,
  esConforme,
  esNoConforme,
};
