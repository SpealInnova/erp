// Tareas de producción del operario (Fase 8a): sus actividades asignadas, con iniciar, pausar,
// fotos, novedades y finalizar. Todo lo que puede llegar dos veces (el celular lo guarda sin
// conexión y lo envía después) lleva id_cliente: si ya llegó, se devuelve lo que ya está.
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const novedadesRepositorio = require("../repositorios/novedadesRepositorio");
const atrasosRepositorio = require("../repositorios/atrasosRepositorio");
const correccionesRepositorio = require("../repositorios/correccionesRepositorio");
const ausenciasRepositorio = require("../repositorios/ausenciasRepositorio");
const archivosAdjuntosRepositorio = require("../repositorios/archivosAdjuntosRepositorio");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const archivosAdjuntos = require("./archivosAdjuntos");
const archivosDrive = require("./archivosDrive");
const proyectoActividades = require("./proyectoActividades");
const novedades = require("./novedades");
const auditoria = require("./auditoria");
const transiciones = require("./transiciones");
const { enTransaccion } = require("./transaccion");
const { ESTADOS_TRABAJO } = require("../dominio/trabajo");
const criticas = require("../dominio/actividadesCriticas");
const {
  horaAceptada,
  minutosTrabajados,
  inicioSemanaColombia,
} = require("../dominio/tiempoTrabajado");
const jornada = require("../dominio/jornadaLaboral");
const { resumenSemana } = require("../dominio/cumplimientoOperarios");
const { estaSuspendida } = require("../dominio/decisionesTarea");
const {
  ErrorTareaNoAsignada,
  ErrorEstadoTarea,
  ErrorTareaSinEvidencia,
  ErrorNovedadNoEncontrada,
  ErrorTareaSuspendida,
} = require("../dominio/erroresProduccion");
const { ErrorArchivoNoEncontrado } = require("../dominio/erroresArchivosAdjuntos");

const TABLA_ACTIVIDADES = "proyecto_actividades";
const TABLA_PERIODOS = "actividad_periodos_trabajo";

// Estado que ve el operario. "En pausa" es una tarea en curso sin periodo abierto; "suspendida",
// una que un supervisor suspendió hasta una fecha (Fase 8a-3).
function estadoOperario(tarea) {
  if (tarea.estado === ESTADOS_TRABAJO.COMPLETADA) return "finalizada";
  if (tarea.estado === criticas.POR_APROBAR) return "por_aprobar";
  if (tarea.suspendida) return "suspendida";
  if (tarea.trabajando_desde) return "en_curso";
  if (tarea.estado === ESTADOS_TRABAJO.EN_CURSO) return "en_pausa";
  return "pendiente";
}

function cerrada(actividad) {
  return criticas.estaFinalizadaOPorAprobar(actividad.estado);
}

async function conTiempos(pool, tareas, ahora = new Date()) {
  const periodos = await periodosTrabajoRepositorio.listarPorActividades(
    pool,
    tareas.map((t) => t.id)
  );
  return tareas.map((tarea) => ({
    ...tarea,
    estado_operario: estadoOperario(tarea),
    minutos_trabajados: minutosTrabajados(
      periodos.filter((p) => p.actividad_id === tarea.id),
      ahora
    ),
  }));
}

async function listarMisTareas(pool, usuarioId, { periodo = "todas" } = {}) {
  const tareas = await produccionRepositorio.listarTareasDeOperario(pool, usuarioId, { periodo });
  return conTiempos(pool, tareas);
}

async function exigirTarea(pool, actividadId, usuarioId) {
  const tarea = await produccionRepositorio.obtenerTareaDeOperario(pool, actividadId, usuarioId);
  if (!tarea) throw new ErrorTareaNoAsignada();
  return tarea;
}

// Solo lo que el operario necesita de un archivo (sin el enlace de Drive: lo abre desde el ERP).
function archivoParaOperario(archivo) {
  return {
    id: archivo.id,
    nombre_archivo: archivo.nombre_archivo,
    mime_type: archivo.mime_type,
    tamano_bytes: archivo.tamano_bytes,
    subido_por_nombre: archivo.subido_por_nombre || null,
    created_at: archivo.created_at,
  };
}

async function obtenerMiTarea(pool, actividadId, usuarioId) {
  const tarea = await exigirTarea(pool, actividadId, usuarioId);
  // Una consulta tras otra (no en paralelo): cada pedido usa una sola conexión.
  const [conTiempo] = await conTiempos(pool, [tarea]);
  const referencia = await archivosAdjuntosRepositorio.listarPorRegistro(
    pool,
    "actividad_instrucciones",
    actividadId
  );
  const fotos = await archivosAdjuntosRepositorio.listarPorRegistro(
    pool,
    TABLA_ACTIVIDADES,
    actividadId
  );
  const lista = await novedadesRepositorio.listarPorActividad(pool, actividadId);
  const periodos = await periodosTrabajoRepositorio.listarPorActividad(pool, actividadId);
  const atrasos = await atrasosRepositorio.listar(pool, {
    estado: "todos",
    actividadId,
    usuarioId,
    limite: 20,
  });
  const correcciones = await correccionesRepositorio.listar(pool, {
    estado: "todas",
    actividadId,
    usuarioId,
    limite: 50,
  });
  const fotosNovedades = [];
  for (const n of lista) {
    fotosNovedades.push(
      await archivosAdjuntosRepositorio.listarPorRegistro(pool, "actividad_novedades", n.id)
    );
  }
  return {
    ...conTiempo,
    archivos_referencia: referencia.map(archivoParaOperario),
    fotos: fotos.map(archivoParaOperario),
    novedades: lista.map((n, i) => ({
      id: n.id,
      tipo: n.tipo,
      descripcion: n.descripcion,
      detiene: Boolean(n.detiene),
      registrada_en: n.registrada_en,
      usuario_nombre: n.usuario_nombre,
      respuesta: n.respuesta,
      atendida_en: n.atendida_en,
      atendida_por_nombre: n.atendida_por_nombre,
      fotos: fotosNovedades[i].map(archivoParaOperario),
    })),
    // Solo los suyos (si la tarea pasó por otra persona, los de ella no se corrigen aquí), con
    // la última corrección pedida de cada uno.
    periodos: periodos
      .filter((p) => Number(p.usuario_id) === Number(usuarioId))
      .map((p) => {
        const correccion = correcciones.find((c) => c.periodo_id === p.id) || null;
        return {
          id: p.id,
          inicio: p.inicio,
          fin: p.fin,
          correccion: correccion && {
            estado: correccion.estado,
            inicio_propuesto: correccion.inicio_propuesto,
            fin_propuesto: correccion.fin_propuesto,
            respuesta: correccion.respuesta,
          },
        };
      }),
    suspension: tarea.suspendida
      ? { hasta: tarea.suspendida_hasta, motivo: tarea.suspension_motivo }
      : null,
    atrasos: atrasos.map(atrasoParaOperario),
  };
}

function atrasoParaOperario(a) {
  return {
    id: a.id,
    causa: a.causa,
    justificacion: a.justificacion,
    fecha_fin_propuesta: a.fecha_fin_propuesta,
    registrado_en: a.registrado_en,
    estado: a.estado,
    respuesta: a.respuesta,
    decidido_en: a.decidido_en,
    decidido_por_nombre: a.decidido_por_nombre,
  };
}

// La tarea suspendida no se trabaja hasta la fecha en que se retoma (409).
function exigirNoSuspendida(actividad) {
  if (estaSuspendida(actividad, jornada.hoyClave())) {
    const hasta = actividad.suspendida_hasta;
    throw new ErrorTareaSuspendida(
      hasta instanceof Date ? jornada.claveDia(hasta) : String(hasta).slice(0, 10)
    );
  }
}

// Repetido: el mismo id_cliente ya llegó (o llegó a la vez y ganó el otro envío).
function esDuplicado(error) {
  return error && error.code === "ER_DUP_ENTRY";
}

// ▶ Iniciar: abre un periodo de trabajo y deja la tarea en curso (la primera vez, con
// iniciada_en). Si ya hay un periodo abierto no abre otro.
async function iniciar(pool, actividadId, usuarioId, datos = {}) {
  const idCliente = datos.id_cliente || null;
  if (await periodosTrabajoRepositorio.buscarPorIdCliente(pool, idCliente)) {
    return obtenerMiTarea(pool, actividadId, usuarioId);
  }
  let resultado;
  try {
    resultado = await enTransaccion(pool, async (conexion) => {
      const actividad = await produccionRepositorio.bloquearActividad(conexion, actividadId);
      if (!actividad || Number(actividad.responsable_id) !== Number(usuarioId)) {
        throw new ErrorTareaNoAsignada();
      }
      if (cerrada(actividad)) {
        throw new ErrorEstadoTarea("Esta tarea ya está finalizada: no se puede iniciar.");
      }
      exigirNoSuspendida(actividad);
      const abierto = await periodosTrabajoRepositorio.obtenerAbierto(conexion, actividadId, {
        bloquear: true,
      });
      if (abierto) return { actividad, periodoId: null };
      const inicio = horaAceptada(datos.registrado_en, {
        desde: await periodosTrabajoRepositorio.ultimoFin(conexion, actividadId),
      });
      const periodoId = await periodosTrabajoRepositorio.crear(conexion, {
        actividadId,
        usuarioId,
        inicio,
        idCliente,
        sinConexion: datos.sin_conexion,
      });
      if (actividad.estado === ESTADOS_TRABAJO.PENDIENTE) {
        await conexion.query(
          `UPDATE proyecto_actividades SET estado = ?, iniciada_en = COALESCE(iniciada_en, ?),
                  updated_by = ? WHERE id = ?`,
          [ESTADOS_TRABAJO.EN_CURSO, inicio, usuarioId, actividadId]
        );
      }
      return { actividad, periodoId };
    });
  } catch (error) {
    if (idCliente && esDuplicado(error)) return obtenerMiTarea(pool, actividadId, usuarioId);
    throw error;
  }
  await registrarInicio(pool, resultado, usuarioId);
  return obtenerMiTarea(pool, actividadId, usuarioId);
}

async function registrarInicio(pool, { actividad, periodoId }, usuarioId) {
  if (!periodoId) return;
  await auditoria.registrar(pool, {
    tabla: TABLA_PERIODOS,
    registroId: periodoId,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: await periodosTrabajoRepositorio.obtenerPorId(pool, periodoId),
  });
  if (actividad.estado !== ESTADOS_TRABAJO.PENDIENTE) return;
  const actualizada = await proyectoActividadesRepositorio.obtenerPorId(pool, actividad.id);
  await transiciones.registrar(pool, {
    entidad: "actividad",
    registroId: actividad.id,
    proyectoId: actividad.proyecto_id,
    estadoAnterior: actividad.estado,
    estadoNuevo: actualizada.estado,
    usuarioId,
  });
  await auditoria.registrar(pool, {
    tabla: TABLA_ACTIVIDADES,
    registroId: actividad.id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: actividad,
    datosNuevos: actualizada,
  });
}

// Cierra el periodo abierto con la hora del celular (en una transacción con la actividad
// bloqueada). Devuelve { anterior, periodoId } o null si no había periodo abierto.
async function cerrarPeriodo(pool, actividadId, usuarioId, { fin, idClienteFin, sinConexion }) {
  return enTransaccion(pool, async (conexion) => {
    const actividad = await produccionRepositorio.bloquearActividad(conexion, actividadId);
    if (!actividad || Number(actividad.responsable_id) !== Number(usuarioId)) {
      throw new ErrorTareaNoAsignada();
    }
    const abierto = await periodosTrabajoRepositorio.obtenerAbierto(conexion, actividadId, {
      bloquear: true,
    });
    if (!abierto) return null;
    await periodosTrabajoRepositorio.cerrar(conexion, abierto.id, {
      fin: horaAceptada(fin, { desde: abierto.inicio }),
      idClienteFin,
      sinConexion,
    });
    return { anterior: abierto, periodoId: abierto.id };
  });
}

async function auditarCierre(pool, cierre, usuarioId) {
  if (!cierre) return;
  await auditoria.registrar(pool, {
    tabla: TABLA_PERIODOS,
    registroId: cierre.periodoId,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: cierre.anterior,
    datosNuevos: await periodosTrabajoRepositorio.obtenerPorId(pool, cierre.periodoId),
  });
}

// ⏸ Pausar: cierra el periodo abierto. La tarea sigue en curso ("En pausa").
async function pausar(pool, actividadId, usuarioId, datos = {}) {
  const idCliente = datos.id_cliente || null;
  if (await periodosTrabajoRepositorio.buscarPorIdCliente(pool, idCliente)) {
    return obtenerMiTarea(pool, actividadId, usuarioId);
  }
  let cierre;
  try {
    cierre = await cerrarPeriodo(pool, actividadId, usuarioId, {
      fin: datos.registrado_en,
      idClienteFin: idCliente,
      sinConexion: datos.sin_conexion,
    });
  } catch (error) {
    if (idCliente && esDuplicado(error)) return obtenerMiTarea(pool, actividadId, usuarioId);
    throw error;
  }
  await auditarCierre(pool, cierre, usuarioId);
  return obtenerMiTarea(pool, actividadId, usuarioId);
}

// 📷 Foto de la tarea (evidencia, tabla proyecto_actividades) o de una de sus novedades.
async function subirFoto(pool, actividadId, usuarioId, { archivo, idCliente, novedadId }) {
  if (idCliente) {
    const existente = await archivosAdjuntosRepositorio.buscarPorIdCliente(pool, idCliente);
    if (existente) return archivoParaOperario(existente);
  }
  const tarea = await exigirTarea(pool, actividadId, usuarioId);
  if (tarea.estado === ESTADOS_TRABAJO.COMPLETADA) {
    throw new ErrorEstadoTarea("Esta tarea ya está finalizada: no se le agregan fotos.");
  }
  let destino = { tabla: TABLA_ACTIVIDADES, registroId: actividadId };
  if (novedadId) {
    const novedad = await novedadesRepositorio.obtenerPorId(pool, novedadId);
    if (!novedad || novedad.actividad_id !== actividadId) throw new ErrorNovedadNoEncontrada();
    destino = { tabla: "actividad_novedades", registroId: novedadId };
  }
  const registro = await archivosAdjuntos.subirArchivo(
    pool,
    { ...destino, archivo, idCliente },
    usuarioId
  );
  return archivoParaOperario(registro);
}

// El contenido de un archivo de la tarea (referencia, foto o foto de una novedad).
async function descargarArchivo(pool, actividadId, archivoId, usuarioId) {
  await exigirTarea(pool, actividadId, usuarioId);
  const archivo = await archivosAdjuntosRepositorio.obtenerPorId(pool, archivoId);
  if (!archivo) throw new ErrorArchivoNoEncontrado();
  let esDeLaTarea =
    ["actividad_instrucciones", TABLA_ACTIVIDADES].includes(archivo.tabla) &&
    archivo.registro_id === actividadId;
  if (archivo.tabla === "actividad_novedades") {
    const novedad = await novedadesRepositorio.obtenerPorId(pool, archivo.registro_id);
    esDeLaTarea = Boolean(novedad) && novedad.actividad_id === actividadId;
  }
  if (!esDeLaTarea) throw new ErrorArchivoNoEncontrado();
  const contenido = await archivosDrive.descargarArchivo(archivo.drive_file_id);
  return { archivo, contenido };
}

// ⚠ Novedad: la crea y avisa (servicios/novedades.js). Si detiene la tarea, cierra el periodo.
async function reportarNovedad(pool, actividadId, usuarioId, datos) {
  const idCliente = datos.id_cliente || null;
  const repetida = await novedadesRepositorio.buscarPorIdCliente(pool, idCliente);
  if (repetida)
    return { novedad: repetida, tarea: await obtenerMiTarea(pool, actividadId, usuarioId) };
  const tarea = await exigirTarea(pool, actividadId, usuarioId);
  if (tarea.estado === ESTADOS_TRABAJO.COMPLETADA) {
    throw new ErrorEstadoTarea("Esta tarea ya está finalizada: no se le reportan novedades.");
  }
  let novedad;
  try {
    novedad = await novedades.crearNovedad(pool, tarea, datos, usuarioId);
  } catch (error) {
    if (idCliente && esDuplicado(error)) {
      return {
        novedad: await novedadesRepositorio.buscarPorIdCliente(pool, idCliente),
        tarea: await obtenerMiTarea(pool, actividadId, usuarioId),
      };
    }
    throw error;
  }
  if (novedad.detiene) {
    const cierre = await cerrarPeriodo(pool, actividadId, usuarioId, {
      fin: novedad.registrada_en,
      sinConexion: datos.sin_conexion,
    });
    await auditarCierre(pool, cierre, usuarioId);
  }
  return { novedad, tarea: await obtenerMiTarea(pool, actividadId, usuarioId) };
}

// ✓ Finalizar: pide al menos una foto o evidencia; vencida, la causa del retraso; crítica, queda
// por aprobar (proyectoActividades.actualizarActividad, la misma regla de siempre). Cierra el
// periodo abierto con la hora del celular. Si ya está finalizada o por aprobar, no cambia nada.
async function finalizar(pool, actividadId, usuarioId, datos = {}) {
  const tarea = await exigirTarea(pool, actividadId, usuarioId);
  if (cerrada(tarea)) return obtenerMiTarea(pool, actividadId, usuarioId);
  exigirNoSuspendida(tarea);
  if ((await proyectoActividadesRepositorio.contarEvidencias(pool, actividadId)) === 0) {
    throw new ErrorTareaSinEvidencia();
  }
  const cambios = { estado: ESTADOS_TRABAJO.COMPLETADA };
  if (datos.causa_retraso) cambios.causa_retraso = datos.causa_retraso;
  if (datos.causa_retraso_detalle) cambios.causa_retraso_detalle = datos.causa_retraso_detalle;
  await proyectoActividades.actualizarActividad(pool, actividadId, cambios, usuarioId, {
    cierrePeriodo: {
      fin: datos.registrado_en,
      idClienteFin: datos.id_cliente,
      sinConexion: datos.sin_conexion,
    },
  });
  return obtenerMiTarea(pool, actividadId, usuarioId);
}

// "Mi semana" del operario (Fase 8a-2): horas por día frente a las 8 h de la jornada, total
// frente a 40 h, lo trabajado fuera de la jornada y lo que finalizó (a tiempo o no).
async function miSemana(pool, usuarioId, { ahora = new Date() } = {}) {
  const desde = inicioSemanaColombia(ahora);
  const periodos = await periodosTrabajoRepositorio.listarDeUsuarioDesde(pool, usuarioId, desde);
  const finalizadas = await produccionRepositorio.listarFinalizadasDesde(pool, [usuarioId], desde);
  const semana = resumenSemana(
    { periodos, finalizadas },
    { lunes: jornada.claveDia(desde), ahora }
  );
  const hoy = semana.dias.find((d) => d.dia === jornada.hoyClave(ahora)) || null;
  return {
    ...semana,
    hoy,
    meta_semana: jornada.MINUTOS_SEMANA,
    solicitudes: await misSolicitudes(pool, usuarioId),
  };
}

// "Mis solicitudes" (Fase 8a-3): sus atrasos, ausencias y correcciones de tiempo, con el estado y
// la respuesta. Lo más reciente primero.
async function misSolicitudes(pool, usuarioId) {
  const atrasos = await atrasosRepositorio.listar(pool, { estado: "todos", usuarioId, limite: 20 });
  const ausencias = await ausenciasRepositorio.listar(pool, { usuarioId, limite: 20 });
  const correcciones = await correccionesRepositorio.listar(pool, {
    estado: "todas",
    usuarioId,
    limite: 20,
  });
  return {
    atrasos: atrasos.map((a) => ({
      ...atrasoParaOperario(a),
      actividad_id: a.actividad_id,
      actividad_descripcion: a.actividad_descripcion,
      codigo_pry: a.codigo_pry,
    })),
    ausencias: ausencias.map((a) => ({
      id: a.id,
      tipo: a.tipo,
      desde: a.desde,
      hasta: a.hasta,
      estado: a.estado,
      origen: a.origen,
      respuesta: a.respuesta,
      soportes: a.soportes,
    })),
    correcciones: correcciones.map((c) => ({
      id: c.id,
      actividad_id: c.actividad_id,
      actividad_descripcion: c.actividad_descripcion,
      inicio_propuesto: c.inicio_propuesto,
      fin_propuesto: c.fin_propuesto,
      estado: c.estado,
      respuesta: c.respuesta,
    })),
  };
}

module.exports = {
  estadoOperario,
  miSemana,
  listarMisTareas,
  obtenerMiTarea,
  iniciar,
  pausar,
  subirFoto,
  descargarArchivo,
  reportarNovedad,
  finalizar,
};
