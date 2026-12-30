// Corrección de tiempos (Fase 8a-3). El operario pide corregir uno de sus periodos de trabajo (por
// ejemplo, uno que olvidó pausar: el ERP solo avisa, no lo cierra) con el nuevo inicio, el nuevo
// fin y la justificación. Lo aprueban o rechazan los supervisores de producción o el responsable
// de la etapa, una sola vez. Al aprobarla se actualiza el periodo (si estaba abierto, queda
// cerrado); los datos anteriores quedan en la auditoría. El nuevo horario no puede quedar en el
// futuro ni cruzarse con otro periodo del operario (400).
const correccionesRepositorio = require("../repositorios/correccionesRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const auditoria = require("./auditoria");
const notificacionesServicio = require("./notificaciones");
const decisionesTarea = require("./decisionesTarea");
const { enTransaccion } = require("./transaccion");
const { destinatariosSolicitud } = require("../dominio/asignacionOperarios");
const {
  ErrorTareaNoAsignada,
  ErrorSolicitudNoEncontrada,
  ErrorSolicitudDecidida,
  ErrorDatosSolicitud,
} = require("../dominio/erroresProduccion");

const TABLA = "periodo_correcciones";
const TABLA_PERIODOS = "actividad_periodos_trabajo";
const MIN_JUSTIFICACION = 10;
const DIAS_ATRAS = 31;
const MAX_HORAS = 24;
const HORA_MS = 60 * 60 * 1000;
const TOLERANCIA_MS = 60 * 1000; // la hora del celular puede ir un poco adelantada

const FORMATO = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function fecha(valor) {
  if (!valor) return null;
  const d = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Lo que no cuadra en el horario propuesto (lista vacía si está bien).
function problemasCorreccion({ inicio, fin, justificacion }, { ahora = new Date() } = {}) {
  const problemas = [];
  const a = fecha(inicio);
  const b = fecha(fin);
  if (!a || !b) problemas.push("Indica la hora de inicio y la de fin.");
  else {
    if (b <= a) problemas.push("La hora de fin debe ser posterior a la de inicio.");
    if (b.getTime() > ahora.getTime() + TOLERANCIA_MS) {
      problemas.push("La hora de fin no puede quedar en el futuro.");
    }
    if (b - a > MAX_HORAS * HORA_MS) {
      problemas.push(`Un periodo de trabajo no puede pasar de ${MAX_HORAS} horas.`);
    }
    if (a.getTime() < ahora.getTime() - DIAS_ATRAS * 24 * HORA_MS) {
      problemas.push(`Solo se corrigen periodos de los últimos ${DIAS_ATRAS} días.`);
    }
  }
  if (String(justificacion || "").trim().length < MIN_JUSTIFICACION) {
    problemas.push(`Explica la corrección (al menos ${MIN_JUSTIFICACION} caracteres).`);
  }
  return problemas;
}

function esDuplicado(error) {
  return error && error.code === "ER_DUP_ENTRY";
}

async function avisarSolicitud(pool, correccion, usuarioId) {
  const usuarios = await usuariosRepositorio.listarActivosConCargo(pool);
  const deEtapa = await proyectoActividadesRepositorio.listarResponsablesDeEtapa(
    pool,
    correccion.proyecto_id,
    correccion.fase
  );
  const destinatarios = destinatariosSolicitud({
    usuarios,
    responsablesEtapa: deEtapa.map((u) => u.id),
    excluir: usuarioId,
  });
  const mensaje = `${correccion.usuario_nombre} pide corregir su tiempo en "${correccion.actividad_descripcion.slice(0, 100)}" (${correccion.codigo_pry}): de ${FORMATO.format(new Date(correccion.inicio_propuesto))} a ${FORMATO.format(new Date(correccion.fin_propuesto))}. ${correccion.justificacion}`;
  for (const destinatario of destinatarios) {
    try {
      await notificacionesServicio.notificar(pool, {
        usuarioId: destinatario,
        tipo: "correccion_tiempo",
        mensaje,
        enlace: `#/produccion?operario=${correccion.usuario_id}&tarea=${correccion.actividad_id}`,
      });
    } catch (error) {
      console.error(
        `No se pudo avisar la corrección ${correccion.id} al usuario ${destinatario}:`,
        error.message
      );
    }
  }
}

// El operario pide corregir un periodo de su tarea.
async function solicitarCorreccion(
  pool,
  actividadId,
  periodoId,
  usuarioId,
  datos,
  { ahora = new Date() } = {}
) {
  const idCliente = datos.id_cliente || null;
  const repetida = await correccionesRepositorio.buscarPorIdCliente(pool, idCliente);
  if (repetida) return repetida;
  const tarea = await produccionRepositorio.obtenerTareaDeOperario(pool, actividadId, usuarioId);
  if (!tarea) throw new ErrorTareaNoAsignada();
  const periodo = await periodosTrabajoRepositorio.obtenerPorId(pool, periodoId);
  if (
    !periodo ||
    Number(periodo.actividad_id) !== Number(actividadId) ||
    Number(periodo.usuario_id) !== Number(usuarioId)
  ) {
    throw new ErrorSolicitudNoEncontrada("No se encontró ese periodo de trabajo.");
  }
  if (await correccionesRepositorio.solicitadaDePeriodo(pool, periodoId)) {
    throw new ErrorSolicitudDecidida(
      "Ya pediste corregir este periodo y está por decidir: espera la respuesta."
    );
  }
  const problemas = problemasCorreccion(datos, { ahora });
  if (problemas.length) throw new ErrorDatosSolicitud(problemas);
  let id;
  try {
    id = await correccionesRepositorio.crear(pool, {
      periodoId,
      usuarioId,
      inicio: fecha(datos.inicio),
      fin: fecha(datos.fin),
      justificacion: String(datos.justificacion).trim(),
      idCliente,
    });
  } catch (error) {
    if (idCliente && esDuplicado(error)) {
      return correccionesRepositorio.buscarPorIdCliente(pool, idCliente);
    }
    throw error;
  }
  const correccion = await correccionesRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: correccion,
  });
  await avisarSolicitud(pool, correccion, usuarioId);
  return correccion;
}

// Aprobar o rechazar (rechazar pide la respuesta), una sola vez.
async function decidirCorreccion(
  pool,
  id,
  { aprobar, respuesta },
  usuarioId,
  { ahora = new Date() } = {}
) {
  const correccion = await correccionesRepositorio.obtenerPorId(pool, id);
  if (!correccion) throw new ErrorSolicitudNoEncontrada("No se encontró la corrección.");
  await decisionesTarea.exigirQuienDecide(pool, correccion, usuarioId);
  const texto = String(respuesta || "").trim();
  if (!aprobar && !texto) throw new ErrorDatosSolicitud(["Escribe la respuesta para el operario."]);

  const { periodoAnterior, anterior } = await enTransaccion(pool, async (conexion) => {
    const fila = await correccionesRepositorio.bloquear(conexion, id);
    if (!fila || fila.estado !== "solicitada") {
      throw new ErrorSolicitudDecidida("Esta corrección ya se decidió.");
    }
    let periodo = null;
    if (aprobar) {
      periodo = await periodosTrabajoRepositorio.bloquear(conexion, fila.periodo_id);
      const problemas = problemasCorreccion(
        {
          inicio: fila.inicio_propuesto,
          fin: fila.fin_propuesto,
          justificacion: fila.justificacion,
        },
        { ahora: new Date(Math.max(ahora.getTime(), new Date(fila.recibido_en).getTime())) }
      ).filter((p) => !p.startsWith("Solo se corrigen"));
      if (problemas.length) throw new ErrorDatosSolicitud(problemas);
      const cruza = await periodosTrabajoRepositorio.cruzaConOtro(conexion, {
        usuarioId: periodo.usuario_id,
        periodoId: periodo.id,
        inicio: fila.inicio_propuesto,
        fin: fila.fin_propuesto,
      });
      if (cruza) {
        throw new ErrorDatosSolicitud([
          "El nuevo horario se cruza con otro periodo de trabajo del operario.",
        ]);
      }
      await periodosTrabajoRepositorio.corregir(conexion, periodo.id, {
        inicio: fila.inicio_propuesto,
        fin: fila.fin_propuesto,
      });
    }
    await correccionesRepositorio.decidir(conexion, id, {
      estado: aprobar ? "aprobada" : "rechazada",
      respuesta: texto,
      decididoPor: usuarioId,
    });
    return { periodoAnterior: periodo, anterior: fila };
  });

  if (periodoAnterior) {
    await auditoria.registrar(pool, {
      tabla: TABLA_PERIODOS,
      registroId: periodoAnterior.id,
      accion: "actualizar",
      usuarioId,
      datosAnteriores: periodoAnterior,
      datosNuevos: await periodosTrabajoRepositorio.obtenerPorId(pool, periodoAnterior.id),
    });
  }
  const decidida = await correccionesRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: decidida,
  });
  if (Number(decidida.usuario_id) !== Number(usuarioId)) {
    await notificacionesServicio.notificar(pool, {
      usuarioId: decidida.usuario_id,
      tipo: "correccion_decidida",
      mensaje: aprobar
        ? `Aprobaron la corrección de tu tiempo en "${decidida.actividad_descripcion.slice(0, 100)}".${texto ? ` ${texto}` : ""}`
        : `No aprobaron la corrección de tu tiempo en "${decidida.actividad_descripcion.slice(0, 100)}": ${texto}`,
      enlace: `#/produccion/tarea/${decidida.actividad_id}`,
    });
  }
  return decidida;
}

async function listarCorrecciones(pool, filtros = {}) {
  return correccionesRepositorio.listar(pool, filtros);
}

module.exports = {
  problemasCorreccion,
  solicitarCorreccion,
  decidirCorreccion,
  listarCorrecciones,
};
