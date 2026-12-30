// Decisiones de los supervisores sobre la tarea de un operario (Fase 8a-3): aplazar, reasignar,
// suspender hasta una fecha y reanudar, sobre cualquier tarea del panel o al decidir un atraso
// reportado (que además se puede rechazar). Las reglas están en dominio/decisionesTarea.js.
//
// Deciden los supervisores de producción en cualquier etapa y el responsable de la etapa en la
// suya; admin y Gerente General, siempre. Todo va en una transacción con el atraso y la actividad
// bloqueados (FOR UPDATE): un atraso se decide una sola vez (si otra persona se adelantó, 409).
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const atrasosRepositorio = require("../repositorios/atrasosRepositorio");
const proyectoActividades = require("./proyectoActividades");
const auditoria = require("./auditoria");
const notificacionesServicio = require("./notificaciones");
const { enTransaccion } = require("./transaccion");
const reglas = require("../dominio/decisionesTarea");
const asignacionOperarios = require("../dominio/asignacionOperarios");
const criticas = require("../dominio/actividadesCriticas");
const { ESTADOS_TRABAJO } = require("../dominio/trabajo");
const { esOperario } = require("../dominio/operarios");
const { hoyClave } = require("../dominio/jornadaLaboral");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
const { ErrorResponsableInvalido } = require("../dominio/erroresProyectos");
const { ErrorActividadNoEncontrada } = require("../dominio/erroresProyectoActividades");
const {
  ErrorDatosSolicitud,
  ErrorEstadoTarea,
  ErrorSolicitudDecidida,
} = require("../dominio/erroresProduccion");

const TABLA = "proyecto_actividades";
const TABLA_ATRASOS = "actividad_atrasos";
const LARGO_DESCRIPCION = 100;

const TIPO_AVISO = {
  reasignar: "tarea_reasignada",
  suspender: "tarea_suspendida",
  reanudar: "tarea_reanudada",
};

const MENSAJE_SIN_PERMISO =
  "Decidir sobre las tareas de los operarios lo hacen los supervisores de producción o el responsable de esa etapa del proyecto.";

function corta(texto) {
  const t = String(texto || "");
  return t.length > LARGO_DESCRIPCION ? `${t.slice(0, LARGO_DESCRIPCION - 1)}…` : t;
}

// Los supervisores en cualquier etapa; el responsable de la etapa en la suya (403 si no).
async function exigirQuienDecide(pool, { proyecto_id: proyectoId, fase }, usuarioId) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
    pool,
    proyectoId,
    fase
  );
  const esResponsableDeEtapa = deEtapa.some((u) => Number(u.id) === Number(usuarioId));
  if (!asignacionOperarios.puedeAsignarOperario(usuario, { esResponsableDeEtapa })) {
    throw new ErrorSinPermiso(MENSAJE_SIN_PERMISO);
  }
}

function finalizada(actividad) {
  return (
    actividad.estado === ESTADOS_TRABAJO.COMPLETADA ||
    criticas.estaFinalizadaOPorAprobar(actividad.estado)
  );
}

// Valida la decisión antes de escribir: permiso, estado de la tarea, fechas y la persona nueva.
async function validar(pool, actividad, accion, datos, usuarioId, { conAtraso, hoy }) {
  await exigirQuienDecide(pool, actividad, usuarioId);
  if (accion !== "rechazar" && finalizada(actividad)) {
    throw new ErrorEstadoTarea("Esta tarea ya está finalizada: no se cambia.");
  }
  const problemas = reglas.problemasDecision(accion, { actividad, datos, hoy, conAtraso });
  if (problemas.length) throw new ErrorDatosSolicitud(problemas);
  if (accion === "reanudar" && !reglas.estaSuspendida(actividad, hoy)) {
    throw new ErrorEstadoTarea("Esta tarea no está suspendida.");
  }
  if (accion === "reasignar") {
    const nuevo = await usuariosRepositorio.buscarPorId(pool, datos.responsable_id);
    if (!nuevo || !nuevo.activo) throw new ErrorResponsableInvalido();
    return nuevo;
  }
  return null;
}

function textoDecision(accion, actualizada, datos) {
  if (accion === "aplazar")
    return `Se aplazó: nueva fecha de fin ${reglas.dia(actualizada.fecha_fin)}.`;
  if (accion === "reasignar") return "Se reasignó a otra persona.";
  if (accion === "suspender") {
    return `Quedó suspendida hasta el ${reglas.dia(actualizada.suspendida_hasta)}.`;
  }
  if (accion === "reanudar") return "Se puede retomar desde hoy.";
  return `No se aceptó: ${String(datos.respuesta || "").trim()}`;
}

// Avisos de la decisión. Con un atraso, al operario que lo reportó le llega la respuesta (y no
// el aviso general de fechas); al nuevo responsable, el de asignación.
async function avisar(pool, { accion, anterior, actualizada, nuevo, atraso, datos, usuarioId }) {
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, actualizada.proyecto_id);
  const tarea = `"${corta(actualizada.descripcion)}" (${proyecto.codigo_pry})`;
  const responsableAnterior = anterior.responsable_id
    ? await usuariosRepositorio.buscarPorId(pool, anterior.responsable_id)
    : null;
  // Reasignada, la tarea ya no es suya: el operario va a su lista.
  const enlaceAnterior = !responsableAnterior
    ? null
    : accion === "reasignar" && esOperario(responsableAnterior)
      ? "#/produccion/mis-tareas"
      : asignacionOperarios.enlaceActividad(actualizada, responsableAnterior);
  const respuesta = String(datos.respuesta || "").trim();

  if (atraso) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: atraso.usuario_id,
      tipo: "atraso_decidido",
      mensaje: `Respondieron tu atraso en ${tarea}. ${textoDecision(accion, actualizada, datos)}${
        respuesta && accion !== "rechazar" ? ` ${respuesta}` : ""
      }`,
      enlace:
        accion === "reasignar" ? "#/produccion/mis-tareas" : `#/produccion/tarea/${actualizada.id}`,
      enviarCorreo: true,
    });
  } else if (
    responsableAnterior &&
    Number(responsableAnterior.id) !== Number(usuarioId) &&
    accion !== "aplazar"
  ) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: responsableAnterior.id,
      tipo: TIPO_AVISO[accion],
      mensaje: `Tu tarea ${tarea}: ${textoDecision(accion, actualizada, datos)}${
        accion === "suspender" ? ` Motivo: ${respuesta}` : ""
      }`,
      enlace: enlaceAnterior,
      enviarCorreo: esOperario(responsableAnterior),
    });
  }
  if (accion === "reasignar") {
    await proyectoActividades.avisarAsignacion(pool, actualizada, nuevo, proyecto);
  } else if (accion === "aplazar" && !atraso) {
    await proyectoActividades.avisarCambioDeFechas(pool, actualizada, usuarioId);
  }
}

// Aplica la decisión. atrasoId: el atraso que se decide (si no, es una decisión directa del
// panel). Devuelve { actividad, atraso }.
async function aplicar(
  pool,
  actividadId,
  accion,
  datos,
  usuarioId,
  { atrasoId = null, ahora = new Date() } = {}
) {
  const anterior = await proyectoActividadesRepositorio.obtenerPorId(pool, actividadId);
  if (!anterior) throw new ErrorActividadNoEncontrada();
  const hoy = hoyClave(ahora);
  const nuevo = await validar(pool, anterior, accion, datos, usuarioId, {
    conAtraso: Boolean(atrasoId),
    hoy,
  });
  const cambios = reglas.cambiosDeDecision(accion, { datos, usuarioId, ahora });
  const cambiaActividad = Object.keys(cambios).length > 0;

  const atrasoAnterior = await enTransaccion(pool, async (conexion) => {
    let atraso = null;
    if (atrasoId) {
      atraso = await atrasosRepositorio.bloquear(conexion, atrasoId);
      if (!atraso || atraso.estado !== "reportado") {
        throw new ErrorSolicitudDecidida("Este atraso ya se decidió.");
      }
    }
    await produccionRepositorio.bloquearActividad(conexion, actividadId);
    if (cambiaActividad) {
      await proyectoActividadesRepositorio.actualizar(conexion, actividadId, {
        ...cambios,
        updated_by: usuarioId,
      });
    }
    if (atrasoId) {
      await atrasosRepositorio.decidir(conexion, atrasoId, {
        estado: reglas.ESTADO_ATRASO[accion],
        respuesta: String(datos.respuesta || "").trim(),
        decididoPor: usuarioId,
      });
    }
    return atraso;
  });

  const actualizada = await proyectoActividadesRepositorio.obtenerPorId(pool, actividadId);
  // Otra persona o una tarea que no se trabaja: el tiempo abierto se cierra ahora.
  if (accion === "reasignar" || accion === "suspender") {
    await proyectoActividades.cerrarPeriodoAbierto(pool, actividadId, null, usuarioId);
  }
  if (cambiaActividad) {
    await auditoria.registrar(pool, {
      tabla: TABLA,
      registroId: actividadId,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: anterior,
      datosNuevos: actualizada,
    });
  }
  let atraso = null;
  if (atrasoId) {
    atraso = await atrasosRepositorio.obtenerPorId(pool, atrasoId);
    await auditoria.registrar(pool, {
      tabla: TABLA_ATRASOS,
      registroId: atrasoId,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: atrasoAnterior,
      datosNuevos: atraso,
    });
  }
  await avisar(pool, { accion, anterior, actualizada, nuevo, atraso, datos, usuarioId });
  return { actividad: actualizada, atraso };
}

module.exports = { MENSAJE_SIN_PERMISO, exigirQuienDecide, aplicar };
