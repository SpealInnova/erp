// Novedades de las tareas de producción (Fase 8a): las reporta el operario, se avisa a
// Producción (y a Calidad si es material no conforme o seguridad) y Producción las responde.
const novedadesRepositorio = require("../repositorios/novedadesRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const auditoria = require("./auditoria");
const notificacionesServicio = require("./notificaciones");
const { tienePermiso } = require("../dominio/permisos");
const { TIPOS_NOVEDAD, destinatariosNovedad } = require("../dominio/novedadesActividad");
const asignacionOperarios = require("../dominio/asignacionOperarios");
const { horaAceptada } = require("../dominio/tiempoTrabajado");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
const { ErrorNovedadNoEncontrada, ErrorNovedadAtendida } = require("../dominio/erroresProduccion");

const TABLA = "actividad_novedades";

const MENSAJE_SIN_PERMISO =
  "Responder novedades lo hace el Director de Operaciones, Calidad o el responsable de la etapa.";

// tarea: la de produccionRepositorio (con codigo_pry). datos: tipo, descripcion, detiene,
// registrada_en (hora del celular) e id_cliente. Devuelve la novedad guardada.
async function crearNovedad(pool, tarea, datos, usuarioId) {
  const id = await novedadesRepositorio.crear(pool, {
    actividadId: tarea.id,
    usuarioId,
    tipo: datos.tipo,
    descripcion: datos.descripcion,
    detiene: datos.detiene,
    registradaEn: horaAceptada(datos.registrada_en),
    idCliente: datos.id_cliente,
  });
  const novedad = await novedadesRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: novedad,
  });
  await avisarNovedad(pool, novedad, tarea, usuarioId);
  return novedad;
}

async function avisarNovedad(pool, novedad, tarea, usuarioId) {
  const usuarios = await usuariosRepositorio.listarActivosConCargo(pool);
  const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
    pool,
    tarea.proyecto_id,
    tarea.fase
  );
  const destinatarios = destinatariosNovedad({
    tipo: novedad.tipo,
    usuarios,
    responsablesEtapa: deEtapa.map((u) => u.id),
    reportadaPor: usuarioId,
  });
  const detiene = novedad.detiene ? " La tarea quedó detenida." : "";
  const mensaje = `Novedad (${TIPOS_NOVEDAD[novedad.tipo]}) de ${novedad.usuario_nombre} en "${tarea.descripcion.slice(0, 100)}" del proyecto ${tarea.codigo_pry}: ${novedad.descripcion}${detiene}`;
  // Si un aviso falla (p. ej. el usuario se borró en ese instante) se anota y se sigue: la
  // novedad ya quedó guardada.
  for (const destinatario of destinatarios) {
    try {
      await notificacionesServicio.notificar(pool, {
        usuarioId: destinatario,
        tipo: "novedad_produccion",
        mensaje,
        enlace: "#/produccion/novedades",
        enviarCorreo: true,
      });
    } catch (error) {
      console.error(
        `No se pudo avisar la novedad ${novedad.id} al usuario ${destinatario}:`,
        error.message
      );
    }
  }
}

// Responde el Director de Operaciones, Calidad (gestionar_operarios) o el responsable de la etapa
// de la actividad; admin y Gerente General siempre.
async function exigirQuienResponde(pool, novedad, usuarioId) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
    pool,
    novedad.proyecto_id,
    novedad.fase
  );
  const esResponsableDeEtapa = deEtapa.some((u) => Number(u.id) === Number(usuarioId));
  const puede =
    asignacionOperarios.puedeAsignarOperario(usuario, { esResponsableDeEtapa }) ||
    tienePermiso(usuario, "gestionar_operarios");
  if (!puede) throw new ErrorSinPermiso(MENSAJE_SIN_PERMISO);
}

async function listarNovedades(pool, filtros = {}) {
  return novedadesRepositorio.listar(pool, filtros);
}

// Responde y marca atendida, una sola vez (409 si ya se atendió). Avisa al operario.
async function responderNovedad(pool, id, { respuesta }, usuarioId) {
  const anterior = await novedadesRepositorio.obtenerPorId(pool, id);
  if (!anterior) throw new ErrorNovedadNoEncontrada();
  await exigirQuienResponde(pool, anterior, usuarioId);
  const cambiadas = await novedadesRepositorio.atender(pool, id, {
    respuesta: respuesta.trim(),
    atendidaPor: usuarioId,
  });
  if (!cambiadas) throw new ErrorNovedadAtendida();
  const novedad = await novedadesRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: novedad,
  });
  if (Number(novedad.usuario_id) !== Number(usuarioId)) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: novedad.usuario_id,
      tipo: "novedad_atendida",
      mensaje: `Respondieron tu novedad en "${novedad.actividad_descripcion.slice(0, 100)}" (${novedad.codigo_pry}): ${novedad.respuesta.slice(0, 300)}`,
      enlace: `#/produccion/tarea/${novedad.actividad_id}`,
      enviarCorreo: true,
    });
  }
  return novedad;
}

module.exports = { crearNovedad, listarNovedades, responderNovedad };
