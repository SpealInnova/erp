// Gestión de riesgos del expediente de diseño (Fase 6a, decisiones del 2026-12-10): plan
// FO-ID-009, lista pre-liberación FO-ID-010 y su resultado. Las reglas están en
// src/dominio/gestionRiesgos.js.
//
// Se edita como el resto del expediente: cualquiera con sesión, mientras está pendiente.
// Aprobar el plan y fijar el resultado exigen aprobar_diseno y que decida alguien distinto de
// quien creó el plan. Editar el plan borra su aprobación; cambiar el plan, los criterios o los
// riesgos borra el resultado: hay que volver a decidirlo.
const expedientesDisenoRepositorio = require("../repositorios/expedientesDisenoRepositorio");
const riesgosDisenoRepositorio = require("../repositorios/riesgosDisenoRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const repositorio = require("../repositorios/gestionRiesgosRepositorio");
const auditoria = require("./auditoria");
const { exigirPermiso, exigirOtroAprobador } = require("./autorizacion");
const gestion = require("../dominio/gestionRiesgos");
const { ESTADOS } = require("../dominio/estadoExpedienteDiseno");
const {
  ErrorExpedienteNoEncontrado,
  ErrorExpedienteNoEditable,
  ErrorResponsableNoExiste,
} = require("../dominio/erroresExpedientesDiseno");
const { ErrorPlanIncompleto } = require("../dominio/erroresGestionRiesgos");

const CATALOGOS = {
  etapas: gestion.ETAPAS_CUBIERTAS,
  metodos: gestion.METODOS_ANALISIS,
  resultados: gestion.RESULTADOS,
};

async function obtenerExpediente(pool, expedienteId) {
  const expediente = await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId);
  if (!expediente) throw new ErrorExpedienteNoEncontrado();
  return expediente;
}

async function expedienteEditable(pool, expedienteId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  if (expediente.estado_liberacion !== ESTADOS.PENDIENTE) throw new ErrorExpedienteNoEditable();
  return expediente;
}

// Cambiar el plan, un criterio o un riesgo deja la lista sin resultado (auditado).
async function invalidarResultado(pool, expediente, usuarioId) {
  if (!expediente.resultado_preliberacion) return;
  await repositorio.fijarResultado(pool, expediente.id, null, usuarioId);
  await auditoria.registrar(pool, {
    tabla: "expedientes_diseno",
    registroId: expediente.id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: expediente,
    datosNuevos: await expedientesDisenoRepositorio.obtenerPorId(pool, expediente.id),
  });
}

async function obtenerGestion(pool, expedienteId) {
  const expediente = await obtenerExpediente(pool, expedienteId);
  const [plan, riesgos, marcados, decidioNombre] = await Promise.all([
    repositorio.obtenerPlan(pool, expedienteId),
    riesgosDisenoRepositorio.listarPorExpediente(pool, expedienteId),
    repositorio.listarCriterios(pool, expedienteId),
    repositorio.nombreDe(pool, expediente.preliberacion_por),
  ]);
  const evaluacion = gestion.evaluarGestion({ plan, riesgos, marcados });
  return {
    plan: plan ? { ...plan, etapas_cubiertas: gestion.etapasDe(plan.etapas_cubiertas) } : null,
    ...evaluacion,
    falta_para_aprobar: gestion.faltaParaAprobar(evaluacion),
    resultado: {
      valor: expediente.resultado_preliberacion,
      por: decidioNombre,
      en: expediente.preliberacion_en,
    },
    editable: expediente.estado_liberacion === ESTADOS.PENDIENTE,
    catalogos: CATALOGOS,
  };
}

// Vacío = sin dato; las etapas se guardan separadas por comas.
function normalizarPlan(datos) {
  const limpio = {};
  for (const campo of repositorio.CAMPOS_PLAN) {
    if (!(campo in datos)) continue;
    const valor = datos[campo];
    if (campo === "etapas_cubiertas") {
      limpio[campo] = valor && valor.length ? gestion.textoEtapas(valor) : null;
    } else {
      limpio[campo] = valor === "" || valor === undefined ? null : valor;
    }
  }
  if (limpio.metodo_analisis && limpio.metodo_analisis !== "otro") limpio.metodo_otro = null;
  return limpio;
}

async function guardarPlan(pool, expedienteId, datos, usuarioId) {
  const expediente = await expedienteEditable(pool, expedienteId);
  if (
    datos.responsable_id &&
    !(await usuariosRepositorio.buscarPorId(pool, datos.responsable_id))
  ) {
    throw new ErrorResponsableNoExiste();
  }
  const anterior = await repositorio.obtenerPlan(pool, expedienteId);
  const limpio = normalizarPlan(datos);
  if (anterior) await repositorio.actualizarPlan(pool, anterior.id, limpio, usuarioId);
  else await repositorio.crearPlan(pool, expedienteId, limpio, usuarioId);
  const plan = await repositorio.obtenerPlan(pool, expedienteId);
  await auditoria.registrar(pool, {
    tabla: "planes_gestion_riesgos",
    registroId: plan.id,
    accion: anterior ? "actualizar" : "crear",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: plan,
  });
  await invalidarResultado(pool, expediente, usuarioId);
  return obtenerGestion(pool, expedienteId);
}

async function aprobarPlan(pool, expedienteId, usuarioId) {
  await expedienteEditable(pool, expedienteId);
  const usuario = await exigirPermiso(pool, usuarioId, "aprobar_diseno");
  const plan = await repositorio.obtenerPlan(pool, expedienteId);
  if (!plan) throw new ErrorPlanIncompleto([]);
  exigirOtroAprobador(usuario, plan.created_by);
  const faltan = gestion.faltantesDelPlan(plan);
  if (faltan.length) throw new ErrorPlanIncompleto(faltan);
  await repositorio.aprobarPlan(pool, plan.id, usuarioId);
  await auditoria.registrar(pool, {
    tabla: "planes_gestion_riesgos",
    registroId: plan.id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: plan,
    datosNuevos: await repositorio.obtenerPlan(pool, expedienteId),
  });
  return obtenerGestion(pool, expedienteId);
}

async function marcarCriterio(pool, expedienteId, clave, datos, usuarioId) {
  const expediente = await expedienteEditable(pool, expedienteId);
  gestion.exigirCriterioManual(clave, datos.cumple);
  const anteriores = await repositorio.listarCriterios(pool, expedienteId);
  const anterior = anteriores.find((c) => c.criterio === clave) || null;
  const fila = await repositorio.guardarCriterio(
    pool,
    expedienteId,
    clave,
    { cumple: datos.cumple ?? null, evidencia: datos.evidencia ? datos.evidencia : null },
    usuarioId
  );
  await auditoria.registrar(pool, {
    tabla: "preliberacion_criterios",
    registroId: fila.id,
    accion: anterior ? "actualizar" : "crear",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: fila,
  });
  await invalidarResultado(pool, expediente, usuarioId);
  return obtenerGestion(pool, expedienteId);
}

async function fijarResultado(pool, expedienteId, resultado, usuarioId) {
  const expediente = await expedienteEditable(pool, expedienteId);
  const usuario = await exigirPermiso(pool, usuarioId, "aprobar_diseno");
  const [plan, riesgos, marcados] = await Promise.all([
    repositorio.obtenerPlan(pool, expedienteId),
    riesgosDisenoRepositorio.listarPorExpediente(pool, expedienteId),
    repositorio.listarCriterios(pool, expedienteId),
  ]);
  if (resultado) exigirOtroAprobador(usuario, plan ? plan.created_by : null);
  gestion.exigirResultadoPosible(resultado, gestion.evaluarGestion({ plan, riesgos, marcados }));
  await repositorio.fijarResultado(pool, expedienteId, resultado, usuarioId);
  await auditoria.registrar(pool, {
    tabla: "expedientes_diseno",
    registroId: expedienteId,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: expediente,
    datosNuevos: await expedientesDisenoRepositorio.obtenerPorId(pool, expedienteId),
  });
  return obtenerGestion(pool, expedienteId);
}

module.exports = {
  CATALOGOS,
  obtenerGestion,
  guardarPlan,
  aprobarPlan,
  marcarCriterio,
  fijarResultado,
  invalidarResultado,
};
