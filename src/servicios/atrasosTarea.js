// Atrasos de las tareas de producción (Fase 8a-3). El operario lo reporta desde el celular (también
// sin señal: id_cliente) con la causa, la justificación y la fecha que propone; se avisa a los
// supervisores de producción y a los responsables de la etapa. Ellos deciden
// (servicios/decisionesTarea.js): aplazar, reasignar, suspender hasta una fecha o rechazar.
const atrasosRepositorio = require("../repositorios/atrasosRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const auditoria = require("./auditoria");
const notificacionesServicio = require("./notificaciones");
const decisionesTarea = require("./decisionesTarea");
const reglas = require("../dominio/decisionesTarea");
const criticas = require("../dominio/actividadesCriticas");
const { destinatariosSolicitud } = require("../dominio/asignacionOperarios");
const { horaAceptada } = require("../dominio/tiempoTrabajado");
const { hoyClave } = require("../dominio/jornadaLaboral");
const {
  ErrorTareaNoAsignada,
  ErrorEstadoTarea,
  ErrorTareaSuspendida,
  ErrorSolicitudDecidida,
  ErrorSolicitudNoEncontrada,
  ErrorDatosSolicitud,
} = require("../dominio/erroresProduccion");

const TABLA = "actividad_atrasos";

function esDuplicado(error) {
  return error && error.code === "ER_DUP_ENTRY";
}

async function avisarAtraso(pool, atraso, usuarioId) {
  const usuarios = await usuariosRepositorio.listarActivosConCargo(pool);
  const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
    pool,
    atraso.proyecto_id,
    atraso.fase
  );
  const destinatarios = destinatariosSolicitud({
    usuarios,
    responsablesEtapa: deEtapa.map((u) => u.id),
    excluir: usuarioId,
  });
  const causa = reglas.CAUSAS_ATRASO[atraso.causa];
  const mensaje = `Atraso (${causa}) de ${atraso.usuario_nombre} en "${atraso.actividad_descripcion.slice(0, 100)}" (${atraso.codigo_pry}): propone terminar el ${atraso.fecha_fin_propuesta}. ${atraso.justificacion}`;
  for (const destinatario of destinatarios) {
    try {
      await notificacionesServicio.notificar(pool, {
        usuarioId: destinatario,
        tipo: "atraso_reportado",
        mensaje,
        enlace: `#/produccion?operario=${atraso.usuario_id}&tarea=${atraso.actividad_id}`,
        enviarCorreo: true,
      });
    } catch (error) {
      console.error(
        `No se pudo avisar el atraso ${atraso.id} al usuario ${destinatario}:`,
        error.message
      );
    }
  }
}

// ⏰ Reportar atraso (el operario, en su tarea). Devuelve el atraso guardado (o el que ya llegó
// con ese id_cliente).
async function reportarAtraso(pool, actividadId, usuarioId, datos, { ahora = new Date() } = {}) {
  const idCliente = datos.id_cliente || null;
  const repetido = await atrasosRepositorio.buscarPorIdCliente(pool, idCliente);
  if (repetido) return repetido;
  const tarea = await produccionRepositorio.obtenerTareaDeOperario(pool, actividadId, usuarioId);
  if (!tarea) throw new ErrorTareaNoAsignada();
  if (criticas.estaFinalizadaOPorAprobar(tarea.estado)) {
    throw new ErrorEstadoTarea("Esta tarea ya está finalizada: no se reporta atraso.");
  }
  const hoy = hoyClave(ahora);
  if (reglas.estaSuspendida(tarea, hoy)) throw new ErrorTareaSuspendida(tarea.suspendida_hasta);
  if (await atrasosRepositorio.reportadoDeActividad(pool, actividadId)) {
    throw new ErrorSolicitudDecidida(
      "Ya reportaste un atraso en esta tarea y está por decidir: espera la respuesta."
    );
  }
  const problemas = reglas.problemasAtraso(datos, { actividad: tarea, hoy });
  if (problemas.length) throw new ErrorDatosSolicitud(problemas);
  let id;
  try {
    id = await atrasosRepositorio.crear(pool, {
      actividadId,
      usuarioId,
      causa: datos.causa,
      justificacion: String(datos.justificacion).trim(),
      fechaFinPropuesta: reglas.dia(datos.fecha_fin_propuesta),
      registradoEn: horaAceptada(datos.registrado_en, { ahora }),
      sinConexion: datos.sin_conexion,
      idCliente,
    });
  } catch (error) {
    if (idCliente && esDuplicado(error)) {
      return atrasosRepositorio.buscarPorIdCliente(pool, idCliente);
    }
    throw error;
  }
  const atraso = await atrasosRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: atraso,
  });
  await avisarAtraso(pool, atraso, usuarioId);
  return atraso;
}

// Decidir un atraso: aplazar, reasignar, suspender o rechazar (una sola vez).
async function decidirAtraso(pool, atrasoId, datos, usuarioId) {
  const atraso = await atrasosRepositorio.obtenerPorId(pool, atrasoId);
  if (!atraso) throw new ErrorSolicitudNoEncontrada("No se encontró el atraso.");
  if (atraso.estado !== "reportado") throw new ErrorSolicitudDecidida("Este atraso ya se decidió.");
  return decisionesTarea.aplicar(pool, atraso.actividad_id, datos.accion, datos, usuarioId, {
    atrasoId,
  });
}

async function listarAtrasos(pool, filtros = {}) {
  return atrasosRepositorio.listar(pool, filtros);
}

module.exports = { reportarAtraso, decidirAtraso, listarAtrasos };
