// Gestión de riesgos del expediente de diseño (Fase 6a, decisiones del usuario del
// 2026-12-10). Única fuente de:
//  - el plan de gestión de riesgos (FO-ID-009): sus datos, las etapas cubiertas y los
//    métodos de análisis, y qué falta para aprobarlo;
//  - la lista de revisión de riesgos pre-liberación (FO-ID-010): sus 13 criterios. 8 los
//    calcula el ERP con el plan y los riesgos registrados; 5 se marcan a mano con "cumple" y
//    evidencia;
//  - el resultado de la lista: "aprobada" exige los 13 criterios y todos los riesgos
//    aceptables. Es requisito para liberar el expediente como Aprobado
//    (src/dominio/liberacionExpediente.js).
const { ErrorCriterioInvalido, ErrorPreliberacionIncompleta } = require("./erroresGestionRiesgos");

// FO-ID-009, "Etapas cubiertas".
const ETAPAS_CUBIERTAS = [
  { clave: "diseno", texto: "Diseño" },
  { clave: "produccion", texto: "Producción" },
  { clave: "instalacion", texto: "Instalación" },
  { clave: "uso", texto: "Uso" },
  { clave: "mantenimiento", texto: "Mantenimiento" },
  { clave: "posproduccion", texto: "Posproducción" },
];

// FO-ID-009, "Método de análisis". "otro" pide escribir cuál (metodo_otro).
const METODOS_ANALISIS = [
  { clave: "matriz", texto: "Matriz de riesgos" },
  { clave: "amef", texto: "AMEF" },
  { clave: "hazop", texto: "HAZOP" },
  { clave: "arbol_fallas", texto: "Árbol de fallas" },
  { clave: "otro", texto: "Otro" },
];

// FO-ID-010, "Resultado".
const RESULTADOS = [
  { clave: "aprobada", texto: "Gestión de riesgos aprobada" },
  { clave: "aprobada_con_restricciones", texto: "Aprobada con restricciones" },
  { clave: "no_aprobada", texto: "No aprobada" },
  { clave: "requiere_acciones", texto: "Requiere acciones adicionales" },
];

// Datos del plan que pide el FO-ID-009 para aprobarlo, en su orden.
const DATOS_PLAN = [
  { campo: "uso_previsto", etiqueta: "Uso previsto" },
  { campo: "mal_uso_previsible", etiqueta: "Mal uso razonablemente previsible" },
  { campo: "responsable_id", etiqueta: "Responsable del plan" },
  { campo: "fecha_elaboracion", etiqueta: "Fecha de elaboración" },
  { campo: "equipo_participante", etiqueta: "Equipo participante" },
  { campo: "etapas_cubiertas", etiqueta: "Etapas cubiertas" },
  { campo: "metodo_analisis", etiqueta: "Método de análisis" },
  { campo: "criterios_aceptabilidad", etiqueta: "Criterios de aceptabilidad" },
  { campo: "criterio_residual_global", etiqueta: "Criterio para riesgo residual global" },
  { campo: "fuentes_posproduccion", etiqueta: "Fuentes de información posproducción" },
  { campo: "registros_requeridos", etiqueta: "Registros requeridos" },
];

const vacio = (valor) => valor === null || valor === undefined || String(valor).trim() === "";

// "diseno,uso" <-> ["diseno", "uso"]: se guardan separadas por comas.
function etapasDe(texto) {
  return String(texto || "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
}
function textoEtapas(lista) {
  return (lista || []).join(",");
}

// Lo que le falta al plan para aprobarlo (etiquetas). Sin plan: todo.
function faltantesDelPlan(plan) {
  if (!plan) return DATOS_PLAN.map((d) => d.etiqueta);
  const faltan = DATOS_PLAN.filter((d) => vacio(plan[d.campo])).map((d) => d.etiqueta);
  if (plan.metodo_analisis === "otro" && vacio(plan.metodo_otro)) {
    faltan.push("Cuál otro método de análisis");
  }
  return faltan;
}

// "Falta X en 2 de 5 riesgos" o null si todos lo tienen.
function enRiesgos(riesgos, campo, etiqueta) {
  if (riesgos.length === 0) return "No hay riesgos registrados";
  const sin = riesgos.filter((r) => vacio(r[campo])).length;
  return sin ? `Falta ${etiqueta} en ${sin} de ${riesgos.length} riesgos` : null;
}
const deRiesgos =
  (campo, etiqueta, okTexto) =>
  ({ riesgos }) => {
    const falta = enRiesgos(riesgos, campo, etiqueta);
    return falta ? { ok: false, porque: falta } : { ok: true, porque: okTexto(riesgos) };
  };
const nRiesgos = (riesgos) => `${riesgos.length} ${riesgos.length === 1 ? "riesgo" : "riesgos"}`;

// Los 13 criterios del FO-ID-010, en su orden. "calcular" ({ plan, riesgos }) los decide
// el ERP; los demás se marcan a mano (preliberacion_criterios).
const CRITERIOS = [
  {
    clave: "plan_aprobado",
    texto: "Existe plan de gestión de riesgos aprobado",
    calcular: ({ plan }) => {
      if (!plan) return { ok: false, porque: "Falta registrar el plan (FO-ID-009)" };
      if (!plan.aprobado_en) return { ok: false, porque: "El plan no está aprobado" };
      return { ok: true, porque: "Plan aprobado" };
    },
  },
  {
    clave: "uso_previsto",
    texto: "Se definió uso previsto y mal uso razonablemente previsible",
    calcular: ({ plan }) => {
      const faltan = ["uso_previsto", "mal_uso_previsible"].filter((c) => !plan || vacio(plan[c]));
      if (faltan.length === 0) return { ok: true, porque: "Definidos en el plan" };
      const nombres = {
        uso_previsto: "el uso previsto",
        mal_uso_previsible: "el mal uso previsible",
      };
      return { ok: false, porque: `Falta en el plan ${faltan.map((c) => nombres[c]).join(" y ")}` };
    },
  },
  {
    clave: "caracteristicas_seguridad",
    texto: "Se identificaron características relacionadas con seguridad",
  },
  {
    clave: "peligros",
    texto: "Se identificaron peligros y situaciones peligrosas",
    calcular: deRiesgos(
      "situacion_peligrosa",
      "la situación peligrosa",
      (r) => `${nRiesgos(r)} con su situación peligrosa`
    ),
  },
  {
    clave: "riesgos_estimados",
    texto: "Se estimaron y evaluaron riesgos",
    calcular: ({ riesgos }) => {
      if (riesgos.length === 0) return { ok: false, porque: "No hay riesgos registrados" };
      const sin = riesgos.filter((r) => vacio(r.severidad) || vacio(r.probabilidad)).length;
      return sin
        ? {
            ok: false,
            porque: `Falta severidad o probabilidad en ${sin} de ${riesgos.length} riesgos`,
          }
        : { ok: true, porque: `${nRiesgos(riesgos)} con su nivel` };
    },
  },
  {
    clave: "controles",
    texto: "Se implementaron controles requeridos",
    calcular: deRiesgos("control", "el control", (r) => `${nRiesgos(r)} con su control`),
  },
  {
    clave: "eficacia_controles",
    texto: "Se verificó eficacia de controles",
    calcular: deRiesgos(
      "verificacion_control",
      "la verificación del control",
      (r) => `${nRiesgos(r)} con el control verificado`
    ),
  },
  {
    clave: "riesgos_por_controles",
    texto: "Se evaluaron riesgos introducidos por controles",
  },
  {
    clave: "residual_individual",
    texto: "Se evaluó riesgo residual individual",
    calcular: deRiesgos("aceptable", "si es aceptable", (r) => {
      const no = r.filter((x) => x.aceptable === "no").length;
      return `${nRiesgos(r)} evaluados${no ? ` (${no} no aceptables)` : ""}`;
    }),
  },
  { clave: "residual_global", texto: "Se evaluó riesgo residual global" },
  {
    clave: "beneficio_riesgo",
    texto: "Se realizó análisis beneficio-riesgo, si aplica",
    admiteNoAplica: true,
  },
  {
    clave: "seguimiento_posproduccion",
    texto: "Se definió seguimiento posproducción",
    calcular: ({ plan }) =>
      plan && !vacio(plan.fuentes_posproduccion)
        ? { ok: true, porque: "Fuentes posproducción definidas en el plan" }
        : { ok: false, porque: "Falta en el plan las fuentes de información posproducción" },
  },
  { clave: "archivo_completo", texto: "Archivo de gestión de riesgos completo" },
];

const MANUALES = CRITERIOS.filter((c) => !c.calcular).map((c) => c.clave);

// Un criterio manual se cumple con "sí" y evidencia, o con "no aplica" donde se admite.
function evaluarManual(criterio, marcado) {
  const cumple = marcado ? marcado.cumple : null;
  const evidencia = marcado ? marcado.evidencia : null;
  if (cumple === "no_aplica" && criterio.admiteNoAplica) return { ok: true, porque: "No aplica" };
  if (cumple === "si") {
    return vacio(evidencia)
      ? { ok: false, porque: "Falta la evidencia" }
      : { ok: true, porque: "Cumple" };
  }
  if (cumple === "no") return { ok: false, porque: "No cumple" };
  return { ok: false, porque: "Sin marcar" };
}

/**
 * Los 13 criterios del FO-ID-010 de un expediente.
 * plan: su plan (o null); riesgos: sus riesgos; marcados: sus filas de
 * preliberacion_criterios.
 */
function evaluarCriterios({ plan = null, riesgos = [], marcados = [] }) {
  return CRITERIOS.map((criterio) => {
    const base = { clave: criterio.clave, texto: criterio.texto };
    if (criterio.calcular) {
      return { ...base, calculado: true, ...criterio.calcular({ plan, riesgos }) };
    }
    const marcado = marcados.find((m) => m.criterio === criterio.clave) || null;
    return {
      ...base,
      calculado: false,
      admite_no_aplica: Boolean(criterio.admiteNoAplica),
      cumple: marcado ? marcado.cumple : null,
      evidencia: marcado ? marcado.evidencia : null,
      ...evaluarManual(criterio, marcado),
    };
  });
}

// Plan, criterios y riesgos no aceptables: lo que muestra la pantalla y revisa la liberación.
function evaluarGestion({ plan = null, riesgos = [], marcados = [] }) {
  const criterios = evaluarCriterios({ plan, riesgos, marcados });
  return {
    criterios,
    cumplidos: criterios.filter((c) => c.ok).length,
    total: criterios.length,
    riesgos_no_aceptables: riesgos.filter((r) => r.aceptable === "no").length,
    plan_faltantes: faltantesDelPlan(plan),
  };
}

// Lo que impide marcar la gestión como aprobada (textos); vacío si se puede.
function faltaParaAprobar(evaluacion) {
  const faltan = evaluacion.criterios
    .filter((c) => !c.ok)
    .map((c) => `${c.texto} (${c.porque.toLowerCase()})`);
  if (evaluacion.riesgos_no_aceptables) {
    const n = evaluacion.riesgos_no_aceptables;
    faltan.push(`${n} ${n === 1 ? "riesgo no aceptable" : "riesgos no aceptables"}`);
  }
  return faltan;
}

// El resultado "aprobada" exige todo; los demás se pueden fijar siempre.
function exigirResultadoPosible(resultado, evaluacion) {
  if (resultado !== "aprobada") return;
  const faltan = faltaParaAprobar(evaluacion);
  if (faltan.length) throw new ErrorPreliberacionIncompleta(faltan);
}

// Marcar un criterio a mano: que exista, que no lo calcule el ERP y que "no aplica" se admita.
function exigirCriterioManual(clave, cumple) {
  const criterio = CRITERIOS.find((c) => c.clave === clave);
  if (!criterio) throw new ErrorCriterioInvalido("Ese criterio no está en el FO-ID-010");
  if (criterio.calcular) {
    throw new ErrorCriterioInvalido(
      `"${criterio.texto}" lo calcula el ERP con el plan y los riesgos: no se marca a mano`
    );
  }
  if (cumple === "no_aplica" && !criterio.admiteNoAplica) {
    throw new ErrorCriterioInvalido(`"${criterio.texto}" no admite "no aplica"`);
  }
  return criterio;
}

module.exports = {
  ETAPAS_CUBIERTAS,
  METODOS_ANALISIS,
  RESULTADOS,
  DATOS_PLAN,
  CRITERIOS,
  MANUALES,
  etapasDe,
  textoEtapas,
  faltantesDelPlan,
  evaluarCriterios,
  evaluarGestion,
  faltaParaAprobar,
  exigirResultadoPosible,
  exigirCriterioManual,
};
