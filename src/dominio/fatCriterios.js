// FAT por criterios (Fase 7b, fila 6.3 de la retroalimentación de Calidad; decisiones del
// usuario del 2026-12-16). Única fuente de las reglas:
//  - el protocolo de la FAT de un equipo sale del expediente de su modelo: cada requisito de
//    entrada (valor y criterio de aceptación) y cada validación (aspecto y criterio);
//  - cada FAT guarda una copia de cada criterio con el valor medido y si cumple ("si", "no" o
//    "no_aplica"); "si" y "no" piden el valor medido y "no_aplica", observaciones;
//  - el resultado lo calcula el ERP: "no_conforme" si alguno no cumple, "conforme" si ninguno
//    falla y al menos uno cumple. Ya no se elige a mano.
// Las FAT anteriores a la 7b no tienen criterios y quedan como están.
const { RESULTADOS_FAT } = require("./modelosProyecto");
const { ErrorFatCriterios, ErrorFatSinCriterios } = require("./erroresModelos");

const ORIGENES = { REQUISITO: "requisito", VALIDACION: "validacion" };
const CUMPLE = { SI: "si", NO: "no", NO_APLICA: "no_aplica" };
const TEXTO_CUMPLE = { si: "Cumple", no: "No cumple", no_aplica: "No aplica" };

const vacio = (v) => v === null || v === undefined || String(v).trim() === "";
const texto = (v) => (vacio(v) ? null : String(v).trim());
const clave = ({ origen, origen_id: id }) => `${origen}:${Number(id)}`;

// requisitos: [{ id, requisito, valor, criterio_aceptacion }]; validaciones: [{ id,
// aspecto_validado, criterio_aceptacion }]. Devuelve las filas del protocolo, en ese orden.
function protocoloFat({ requisitos = [], validaciones = [] }) {
  return [
    ...requisitos.map((r) => ({
      origen: ORIGENES.REQUISITO,
      origen_id: Number(r.id),
      criterio: String(r.requisito).slice(0, 255),
      valor_esperado: texto(r.valor),
      criterio_aceptacion: texto(r.criterio_aceptacion),
    })),
    ...validaciones.map((v) => ({
      origen: ORIGENES.VALIDACION,
      origen_id: Number(v.id),
      criterio: String(v.aspecto_validado).slice(0, 255),
      valor_esperado: null,
      criterio_aceptacion: texto(v.criterio_aceptacion),
    })),
  ];
}

// Sin requisitos ni validaciones no hay con qué probar el equipo (409).
function exigirProtocolo(protocolo, codigoExpediente) {
  if (protocolo.length === 0) throw new ErrorFatSinCriterios(codigoExpediente);
}

// Une el protocolo con lo que se midió. Cada fila del protocolo se responde una vez y no
// sobra ninguna (400 con lo que falta o sobra).
function armarCriterios(protocolo, respuestas = []) {
  const porClave = new Map();
  const problemas = [];
  respuestas.forEach((r) => {
    const k = clave(r);
    if (porClave.has(k)) problemas.push(`El criterio ${k} viene repetido`);
    porClave.set(k, r);
  });
  const esperadas = new Set(protocolo.map(clave));
  [...porClave.keys()]
    .filter((k) => !esperadas.has(k))
    .forEach((k) => problemas.push(`El criterio ${k} no es del protocolo de este equipo`));

  const filas = protocolo.map((fila) => {
    const r = porClave.get(clave(fila));
    if (!r || vacio(r.cumple)) {
      problemas.push(`Falta decir si cumple: ${fila.criterio}`);
      return null;
    }
    if (!Object.values(CUMPLE).includes(r.cumple)) {
      problemas.push(`"${r.cumple}" no es una respuesta válida: ${fila.criterio}`);
      return null;
    }
    if (r.cumple !== CUMPLE.NO_APLICA && vacio(r.valor_medido)) {
      problemas.push(`Falta el valor medido: ${fila.criterio}`);
    }
    if (r.cumple === CUMPLE.NO_APLICA && vacio(r.observaciones)) {
      problemas.push(`"No aplica" pide decir por qué: ${fila.criterio}`);
    }
    return {
      ...fila,
      valor_medido: texto(r.valor_medido),
      cumple: r.cumple,
      observaciones: texto(r.observaciones),
    };
  });
  if (problemas.length) throw new ErrorFatCriterios(problemas);
  return filas;
}

// El resultado de la FAT sale de sus criterios.
function resultadoFat(filas) {
  if (filas.some((f) => f.cumple === CUMPLE.NO)) return RESULTADOS_FAT.NO_CONFORME;
  if (filas.some((f) => f.cumple === CUMPLE.SI)) return RESULTADOS_FAT.CONFORME;
  throw new ErrorFatCriterios([
    'Con todos los criterios en "no aplica" la prueba no demuestra nada: al menos uno debe cumplirse.',
  ]);
}

module.exports = {
  ORIGENES,
  CUMPLE,
  TEXTO_CUMPLE,
  protocoloFat,
  exigirProtocolo,
  armarCriterios,
  resultadoFat,
};
