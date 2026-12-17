const cotizacionesRepositorio = require("../repositorios/cotizacionesRepositorio");
const cotizacionRequisitosRepositorio = require("../repositorios/cotizacionRequisitosRepositorio");
const { rentabilidadProyecto } = require("../dominio/margenCotizacion");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const auditoria = require("./auditoria");
const coherencia = require("./coherenciaProyecto");
const comercial = require("../dominio/comercialEntrega");
const { ESTADOS: ESTADOS_COTIZACION } = require("../dominio/estadoCotizacion");
const { ErrorProyectoNoEncontrado, ErrorCotizacionInvalida } = require("../dominio/erroresProyectos");
const {
  ErrorCotizacionNoEsDelProyecto,
  ErrorPresupuestoAutomatico,
} = require("../dominio/erroresComercialEntrega");

/* Cotizaciones del proyecto y presupuesto automático (Fase 4, decisiones del 2026-12-10).
   Cada cotización es de un solo proyecto (cotizaciones.proyecto_id); la de origen sigue en
   proyectos.cotizacion_id. Con cotizaciones aceptadas, el presupuesto es su suma antes de IVA
   y se recalcula al ligar, aceptar, versionar o quitar una. Las reglas están en
   dominio/comercialEntrega.js. Lo hace cualquiera con sesión, igual que editar el proyecto. */

const TABLA = "proyectos";
const TABLA_COTIZACIONES = "cotizaciones";

async function obtenerProyecto(pool, proyectoId) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, proyectoId);
  if (!proyecto) throw new ErrorProyectoNoEncontrado();
  return proyecto;
}

// Presupuesto que sale de las cotizaciones aceptadas del proyecto, o null si no tiene.
async function presupuestoCalculado(pool, proyectoId) {
  const cotizaciones = await cotizacionesRepositorio.listarConItemsDeProyecto(pool, proyectoId);
  return comercial.presupuestoDeCotizaciones(cotizaciones);
}

// Fase 7d (fila 7.2): venta, presupuesto de costos, rentabilidad real y márgenes, antes de IVA,
// con las cotizaciones aceptadas del proyecto (dominio/margenCotizacion.js). null sin aceptadas.
async function rentabilidad(pool, proyectoId, costoReal) {
  const cotizaciones = await cotizacionesRepositorio.listarConItemsDeProyecto(pool, proyectoId);
  return rentabilidadProyecto(cotizaciones, costoReal);
}

const iguales = (a, b) => a !== null && b !== null && Math.abs(Number(a) - Number(b)) < 0.005;

// Deja el presupuesto en la suma de las cotizaciones aceptadas (si tiene); queda en la
// auditoría. Sin aceptadas no lo toca: sigue siendo manual. Devuelve el proyecto.
async function recalcularPresupuesto(pool, proyectoId, usuarioId) {
  const anterior = await obtenerProyecto(pool, proyectoId);
  const calculado = await presupuestoCalculado(pool, proyectoId);
  const actual = anterior.presupuesto_estimado === null ? null : Number(anterior.presupuesto_estimado);
  if (calculado === null || iguales(actual, calculado)) return anterior;
  await proyectosRepositorio.actualizar(pool, proyectoId, { presupuesto_estimado: calculado });
  const actualizado = await proyectosRepositorio.obtenerPorId(pool, proyectoId);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: proyectoId,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });
  return actualizado;
}

// Al crear o editar el proyecto: si el presupuesto es automático (hay cotizaciones aceptadas o
// se liga la de origen), no se escribe a mano. Mandar el valor que ya tiene (el formulario lo
// reenvía) no es escribirlo. "referencia": el valor contra el que se compara.
function exigirPresupuestoNoManual(enviado, automatico, referencia) {
  if (enviado === undefined || !automatico) return;
  if (!iguales(enviado, referencia)) throw new ErrorPresupuestoAutomatico();
}

// La cotización existe, está aceptada y se puede ligar al proyecto: mismo cliente y no es de
// otro proyecto (ni la tiene otro como origen, de antes de la Fase 4). "proyecto" puede ser
// uno por crear ({ id: null, cliente_id, codigo_pry }).
async function exigirLigable(pool, cotizacionId, proyecto) {
  const cotizacion = await cotizacionesRepositorio.obtenerPorId(pool, cotizacionId);
  if (!cotizacion || cotizacion.estado !== ESTADOS_COTIZACION.ACEPTADA) {
    throw new ErrorCotizacionInvalida();
  }
  const otro = (await cotizacionesRepositorio.listarProyectosQueLaUsan(pool, cotizacionId)).find(
    (p) => Number(p.id) !== Number(proyecto.id)
  );
  comercial.exigirCotizacionLigable(
    { ...cotizacion, proyecto_id: otro ? otro.id : cotizacion.proyecto_id },
    proyecto,
    otro ? otro.codigo_pry : null
  );
  return cotizacion;
}

// Liga la cotización al proyecto (queda en la auditoría de la cotización).
async function fijarProyecto(pool, cotizacion, proyectoId, usuarioId) {
  if (Number(cotizacion.proyecto_id) === Number(proyectoId)) return;
  await cotizacionesRepositorio.fijarProyecto(pool, cotizacion.id, proyectoId);
  const actualizada = await cotizacionesRepositorio.obtenerPorId(pool, cotizacion.id);
  await auditoria.registrar(pool, {
    tabla: TABLA_COTIZACIONES,
    registroId: cotizacion.id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: cotizacion,
    datosNuevos: actualizada,
  });
}

// Al eliminar un proyecto sus cotizaciones quedan sin proyecto, con auditoría (Fase 5, D15.a):
// vuelven a "aceptadas sin proyecto" y se pueden ligar a otro.
async function liberarCotizaciones(pool, proyectoId, usuarioId) {
  const ligadas = await cotizacionesRepositorio.listarLigadas(pool, proyectoId);
  for (const cotizacion of ligadas) {
    await fijarProyecto(pool, cotizacion, null, usuarioId);
  }
}

// Las cotizaciones del proyecto (la de origen marcada) y su presupuesto.
async function listarCotizaciones(pool, proyectoId) {
  const proyecto = await obtenerProyecto(pool, proyectoId);
  const filas = await cotizacionesRepositorio.listarDeProyecto(pool, proyectoId);
  const calculado = await presupuestoCalculado(pool, proyectoId);
  const actual = proyecto.presupuesto_estimado === null ? null : Number(proyecto.presupuesto_estimado);
  return {
    cotizaciones: filas.map((c) => ({
      ...c,
      origen: Number(proyecto.cotizacion_id) === Number(c.id),
      // origen de varios proyectos (antes de la Fase 4): no se ligó sola
      por_revisar: !c.proyecto_id,
    })),
    presupuesto: {
      actual,
      de_cotizaciones: calculado,
      automatico: calculado !== null,
      // un presupuesto cargado antes de la Fase 4 que no cuadra (D1.d)
      por_revisar: calculado !== null && !iguales(actual, calculado),
    },
    // para "Ligar cotización"
    disponibles: await cotizacionesRepositorio.listarAceptadasSinProyecto(pool, proyecto.cliente_id),
    // Fase 7d: requisitos del cliente de sus cotizaciones (sin las rechazadas)
    requisitos: await cotizacionRequisitosRepositorio.listarDeProyecto(pool, proyectoId),
  };
}

async function ligarCotizacion(pool, proyectoId, cotizacionId, usuarioId) {
  const proyecto = await obtenerProyecto(pool, proyectoId);
  coherencia.exigirProyectoActivo(proyecto);
  const cotizacion = await exigirLigable(pool, cotizacionId, proyecto);
  await fijarProyecto(pool, cotizacion, proyectoId, usuarioId);
  await recalcularPresupuesto(pool, proyectoId, usuarioId);
  return listarCotizaciones(pool, proyectoId);
}

async function quitarCotizacion(pool, proyectoId, cotizacionId, usuarioId) {
  const proyecto = await obtenerProyecto(pool, proyectoId);
  coherencia.exigirProyectoActivo(proyecto);
  const cotizacion = await cotizacionesRepositorio.obtenerPorId(pool, cotizacionId);
  if (!cotizacion || Number(cotizacion.proyecto_id) !== Number(proyectoId)) {
    throw new ErrorCotizacionNoEsDelProyecto();
  }
  comercial.exigirCotizacionQuitable(cotizacion, proyecto);
  await cotizacionesRepositorio.fijarProyecto(pool, cotizacionId, null);
  await auditoria.registrar(pool, {
    tabla: TABLA_COTIZACIONES,
    registroId: cotizacionId,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: cotizacion,
    datosNuevos: await cotizacionesRepositorio.obtenerPorId(pool, cotizacionId),
  });
  await recalcularPresupuesto(pool, proyectoId, usuarioId);
  return listarCotizaciones(pool, proyectoId);
}

// "Usar el valor de las cotizaciones" (presupuesto por revisar).
async function usarPresupuestoDeCotizaciones(pool, proyectoId, usuarioId) {
  await recalcularPresupuesto(pool, proyectoId, usuarioId);
  return listarCotizaciones(pool, proyectoId);
}

module.exports = {
  presupuestoCalculado,
  rentabilidad,
  recalcularPresupuesto,
  exigirPresupuestoNoManual,
  exigirLigable,
  fijarProyecto,
  liberarCotizaciones,
  listarCotizaciones,
  ligarCotizacion,
  quitarCotizacion,
  usarPresupuestoDeCotizaciones,
};
