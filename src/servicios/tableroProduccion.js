// Panel de Producción (Fase 8a y 8a-2): por operario, su disponibilidad ahora, la tarea y el
// proyecto en que trabaja, hasta cuándo está ocupado, su carga de 7 días, las horas de hoy y de
// la semana, sus indicadores del periodo (semana o mes) y sus tareas abiertas (avance, en riesgo,
// vencidas, fotos); las alertas; y "Por asignar": las actividades de la etapa actual de los
// proyectos activos que no tienen responsable.
//
// Quién ve qué (asignacionOperarios.alcanceProduccion): con ver_panel_produccion, todo; el
// responsable de una etapa, solo los operarios y tareas de sus etapas, sin indicadores ni horas
// por persona; los demás, 403.
//
// Fase 8a-3: las ausencias aprobadas descuentan la capacidad (disponibilidad, ocupado hasta,
// carga, en riesgo y utilización); las tareas suspendidas no cuentan; y las alertas suman lo que
// está por decidir (atrasos, correcciones y, con gestionar_ausencias, ausencias) y las tareas
// afectadas por una ausencia aprobada.
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const novedadesRepositorio = require("../repositorios/novedadesRepositorio");
const faseResponsablesRepositorio = require("../repositorios/proyectoFaseResponsablesRepositorio");
const archivosAdjuntosRepositorio = require("../repositorios/archivosAdjuntosRepositorio");
const atrasosRepositorio = require("../repositorios/atrasosRepositorio");
const correccionesRepositorio = require("../repositorios/correccionesRepositorio");
const ausenciasRepositorio = require("../repositorios/ausenciasRepositorio");
const ausenciasDominio = require("../dominio/ausencias");
const { tienePermiso } = require("../dominio/permisos");
const archivosDrive = require("./archivosDrive");
const { CARGOS_OPERARIOS, esOperario } = require("../dominio/operarios");
const {
  minutosTrabajados,
  minutosEnIntervalo,
  inicioDiaColombia,
  inicioSemanaColombia,
} = require("../dominio/tiempoTrabajado");
const jornada = require("../dominio/jornadaLaboral");
const cumplimiento = require("../dominio/cumplimientoOperarios");
const { alcanceProduccion, MENSAJE_SIN_PANEL } = require("../dominio/asignacionOperarios");
const { ErrorSinPermiso } = require("../dominio/erroresPermisos");
const { ErrorArchivoNoEncontrado } = require("../dominio/erroresArchivosAdjuntos");
const { estadoOperario } = require("./produccionOperario");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const { ErrorActividadNoEncontrada } = require("../dominio/erroresProyectoActividades");

const PERIODOS = ["semana", "mes"];
const DIA_MS = 24 * 60 * 60 * 1000;
// Las ausencias aprobadas se leen hasta un año adelante: cubren "ocupado hasta" y la carga.
const HORIZONTE_AUSENCIAS_MS = 400 * DIA_MS;

// Qué ve el usuario del módulo Producción: { alcance: "completo" | "etapas" | null, etapas }.
// etapas: las (proyecto_id, fase) de proyectos activos de las que es responsable.
async function obtenerAlcance(pool, usuarioId) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  if (!usuario || esOperario(usuario)) return { alcance: null, etapas: [], usuario };
  const etapas = await faseResponsablesRepositorio.listarEtapasDeUsuario(pool, usuarioId);
  return {
    alcance: alcanceProduccion(usuario, { esResponsableDeEtapa: etapas.length > 0 }),
    etapas,
    usuario,
  };
}

// El alcance, o 403 si no ve el módulo.
async function exigirAlcance(pool, usuarioId) {
  const resultado = await obtenerAlcance(pool, usuarioId);
  if (!resultado.alcance) throw new ErrorSinPermiso(MENSAJE_SIN_PANEL);
  return resultado;
}

function enEtapas(etapas) {
  const claves = new Set(etapas.map((e) => `${e.proyecto_id}|${e.fase}`));
  return (registro) => claves.has(`${registro.proyecto_id}|${registro.fase}`);
}

// Operarios activos (id, nombre y cargo; sin correo ni documento).
async function listarOperariosActivos(pool) {
  const usuarios = await usuariosRepositorio.listarActivosConCargo(pool);
  return usuarios.filter(esOperario).map((u) => ({ id: u.id, nombre: u.nombre, cargo: u.cargo }));
}

function contar(tareas) {
  const cuenta = {
    en_curso: 0,
    en_pausa: 0,
    pendientes: 0,
    vencidas: 0,
    por_aprobar: 0,
    suspendidas: 0,
  };
  for (const tarea of tareas) {
    const estado = tarea.estado_operario;
    if (estado === "en_curso") cuenta.en_curso += 1;
    if (estado === "en_pausa") cuenta.en_pausa += 1;
    if (estado === "pendiente") cuenta.pendientes += 1;
    if (estado === "por_aprobar") cuenta.por_aprobar += 1;
    if (estado === "suspendida") cuenta.suspendidas += 1;
    if (tarea.vencida) cuenta.vencidas += 1;
  }
  return cuenta;
}

// Primer día del mes de Colombia, a la medianoche de Colombia.
function inicioMesColombia(ahora) {
  return jornada.inicioDia(`${jornada.hoyClave(ahora).slice(0, 8)}01`);
}

// Ausencias aprobadas de los operarios, desde `desde` hasta un año adelante, agrupadas por
// operario (las filas y sus intervalos).
async function ausenciasPorOperario(pool, ids, desde, ahora) {
  const filas = await ausenciasRepositorio.aprobadasEntre(
    pool,
    ids,
    desde,
    new Date(new Date(ahora).getTime() + HORIZONTE_AUSENCIAS_MS)
  );
  const porOperario = {};
  for (const id of ids) {
    const suyas = filas.filter((a) => a.usuario_id === id);
    porOperario[id] = { filas: suyas, intervalos: ausenciasDominio.intervalosAprobados(suyas) };
  }
  return porOperario;
}

function intervalosDe(ausencias, id) {
  return (ausencias[id] && ausencias[id].intervalos) || [];
}

// Las tareas abiertas de los operarios con su estado, tiempo trabajado, avance y riesgo.
async function tareasAbiertas(pool, ids, ahora, ausencias = {}) {
  const abiertas = await produccionRepositorio.listarAbiertasDeResponsables(pool, ids);
  const periodos = await periodosTrabajoRepositorio.listarPorActividades(
    pool,
    abiertas.map((t) => t.id)
  );
  return abiertas.map((t) => {
    const tarea = {
      ...t,
      estado_operario: estadoOperario(t),
      minutos_trabajados: minutosTrabajados(
        periodos.filter((p) => p.actividad_id === t.id),
        ahora
      ),
    };
    return {
      ...tarea,
      avance: cumplimiento.avanceTarea(tarea),
      en_riesgo: cumplimiento.enRiesgo(tarea, {
        ahora,
        ausencias: intervalosDe(ausencias, t.responsable_id),
      }),
    };
  });
}

// Periodo abierto fuera de la jornada, o abierto desde otro día: posible olvido.
function periodoOlvidado(tarea, ahora) {
  if (!tarea.trabajando_desde) return false;
  return (
    jornada.fueraDeHorario(ahora) ||
    jornada.claveDia(tarea.trabajando_desde) < jornada.hoyClave(ahora)
  );
}

const ORDEN_ALERTAS = {
  atraso: 0,
  ausencia: 1,
  correccion: 2,
  periodo_abierto: 3,
  afectada_ausencia: 4,
  vencida: 5,
  en_riesgo: 6,
};

// Lo que está por decidir (Fase 8a-3), ya filtrado por el alcance.
function alertasPorDecidir({ atrasos, correcciones, ausencias }) {
  const lista = [];
  for (const a of atrasos) {
    lista.push({
      tipo: "atraso",
      atraso_id: a.id,
      operario_id: a.usuario_id,
      operario: a.usuario_nombre,
      actividad_id: a.actividad_id,
      proyecto_id: a.proyecto_id,
      fase: a.fase,
      codigo_pry: a.codigo_pry,
      descripcion: a.actividad_descripcion,
      fecha_fin: a.actividad_fecha_fin,
      causa: a.causa,
      justificacion: a.justificacion,
      fecha_fin_propuesta: a.fecha_fin_propuesta,
      registrado_en: a.registrado_en,
    });
  }
  for (const c of correcciones) {
    lista.push({
      tipo: "correccion",
      correccion_id: c.id,
      operario_id: c.usuario_id,
      operario: c.usuario_nombre,
      actividad_id: c.actividad_id,
      proyecto_id: c.proyecto_id,
      fase: c.fase,
      codigo_pry: c.codigo_pry,
      descripcion: c.actividad_descripcion,
      inicio_actual: c.inicio_actual,
      fin_actual: c.fin_actual,
      inicio_propuesto: c.inicio_propuesto,
      fin_propuesto: c.fin_propuesto,
      justificacion: c.justificacion,
    });
  }
  for (const a of ausencias) {
    lista.push({
      tipo: "ausencia",
      ausencia_id: a.id,
      operario_id: a.usuario_id,
      operario: a.usuario_nombre,
      tipo_ausencia: a.tipo,
      desde: a.desde,
      hasta: a.hasta,
      justificacion: a.justificacion,
    });
  }
  return lista;
}

function alertas(operarios, porDecidir = []) {
  const lista = [...porDecidir];
  for (const operario of operarios) {
    for (const tarea of operario.tareas) {
      const base = {
        operario_id: operario.id,
        operario: operario.nombre,
        actividad_id: tarea.id,
        proyecto_id: tarea.proyecto_id,
        fase: tarea.fase,
        codigo_pry: tarea.codigo_pry,
        descripcion: tarea.descripcion,
        fecha_fin: tarea.fecha_fin,
      };
      if (tarea.periodo_olvidado) {
        lista.push({ ...base, tipo: "periodo_abierto", desde: tarea.trabajando_desde });
      }
      if (tarea.ausencia_que_afecta) {
        lista.push({ ...base, tipo: "afectada_ausencia", ausencia: tarea.ausencia_que_afecta });
      }
      if (tarea.vencida && tarea.estado_operario !== "por_aprobar") {
        lista.push({ ...base, tipo: "vencida" });
      } else if (tarea.en_riesgo) {
        lista.push({ ...base, tipo: "en_riesgo" });
      }
    }
  }
  return lista.sort((a, b) => ORDEN_ALERTAS[a.tipo] - ORDEN_ALERTAS[b.tipo]);
}

// La primera ausencia aprobada que cae antes de la fecha de fin de una tarea abierta.
function ausenciaQueAfecta(tarea, filas, ahora) {
  if (["finalizada", "por_aprobar", "suspendida"].includes(tarea.estado_operario)) return null;
  const ausencia = (filas || []).find((a) => ausenciasDominio.afectaTarea(a, tarea, { ahora }));
  return ausencia
    ? { id: ausencia.id, tipo: ausencia.tipo, desde: ausencia.desde, hasta: ausencia.hasta }
    : null;
}

// Indicadores por operario del periodo (solo con alcance completo).
async function indicadoresPorOperario(
  pool,
  ids,
  { desde, ahora, periodosRecientes, ausencias = {} }
) {
  const finalizadas = await produccionRepositorio.listarFinalizadasDesde(pool, ids, desde);
  const periodosFinalizadas = await periodosTrabajoRepositorio.listarPorActividades(
    pool,
    finalizadas.map((f) => f.id)
  );
  const programadas = await produccionRepositorio.listarProgramadas(
    pool,
    ids,
    jornada.claveDia(desde)
  );
  const detenciones = await produccionRepositorio.listarDetencionesDesde(pool, ids, desde);
  const devoluciones = await produccionRepositorio.contarDevolucionesDesde(pool, ids, desde);
  const porOperario = {};
  for (const id of ids) {
    const suyas = finalizadas
      .filter((f) => f.responsable_id === id)
      .map((f) => ({
        ...f,
        minutos_trabajados: minutosTrabajados(
          periodosFinalizadas.filter((p) => p.actividad_id === f.id),
          ahora
        ),
      }));
    porOperario[id] = cumplimiento.indicadores(
      {
        finalizadas: suyas,
        programadas: programadas.filter((p) => p.responsable_id === id),
        periodos: periodosRecientes.filter((p) => p.usuario_id === id),
        // Lo detenido antes del periodo no cuenta.
        novedades: detenciones
          .filter((n) => n.usuario_id === id)
          .map((n) => ({
            ...n,
            registrada_en: new Date(Math.max(new Date(n.registrada_en), desde)),
          })),
        devoluciones: devoluciones[id] || 0,
      },
      { desde, ahora, ausencias: intervalosDe(ausencias, id) }
    );
  }
  return porOperario;
}

async function obtenerTablero(pool, { usuarioId, periodo = "semana", ahora = new Date() } = {}) {
  const { alcance, etapas, usuario } = await exigirAlcance(pool, usuarioId);
  const completo = alcance === "completo";
  const elPeriodo = PERIODOS.includes(periodo) ? periodo : "semana";
  const desdeHoy = inicioDiaColombia(ahora);
  const desdeSemana = inicioSemanaColombia(ahora);
  const desdePeriodo = elPeriodo === "mes" ? inicioMesColombia(ahora) : desdeSemana;
  const desdePeriodos = desdePeriodo < desdeSemana ? desdePeriodo : desdeSemana;

  const operarios = await listarOperariosActivos(pool);
  const ids = operarios.map((o) => o.id);
  // Una consulta tras otra (no en paralelo): cada pedido usa una sola conexión.
  const ausencias = await ausenciasPorOperario(pool, ids, desdePeriodos, ahora);
  const tareas = await tareasAbiertas(pool, ids, ahora, ausencias);
  const periodosRecientes = await periodosTrabajoRepositorio.listarDesde(pool, desdePeriodos);
  const novedadesAbiertas = await novedadesRepositorio.contarAbiertasPorUsuario(pool);
  const delAlcance = completo ? () => true : enEtapas(etapas);
  const atrasos = (await atrasosRepositorio.listar(pool, { estado: "reportado" })).filter(
    delAlcance
  );
  const correcciones = (
    await correccionesRepositorio.listar(pool, { estado: "solicitada" })
  ).filter(delAlcance);
  const ausenciasPorDecidir = tienePermiso(usuario, ausenciasDominio.PERMISO_AUSENCIAS)
    ? await ausenciasRepositorio.listar(pool, { estado: "solicitada" })
    : [];
  const porAsignar = (await produccionRepositorio.listarPorAsignar(pool)).filter(delAlcance);
  const fotos = await produccionRepositorio.listarFotosDeTareas(
    pool,
    tareas.filter(delAlcance).map((t) => t.id)
  );
  const indicadores = completo
    ? await indicadoresPorOperario(pool, ids, {
        desde: desdePeriodo,
        ahora,
        periodosRecientes,
        ausencias,
      })
    : {};
  const ultimos = completo ? await produccionRepositorio.ultimoRegistroPorUsuario(pool, ids) : {};

  const filas = operarios
    .map((operario) => {
      const todas = tareas.filter((t) => t.responsable_id === operario.id);
      const suyasAusencias = (ausencias[operario.id] && ausencias[operario.id].filas) || [];
      const intervalos = intervalosDe(ausencias, operario.id);
      const visibles = todas.filter(delAlcance).map((t) => {
        const atraso = atrasos.find((a) => a.actividad_id === t.id);
        return {
          ...t,
          periodo_olvidado: periodoOlvidado(t, ahora),
          fotos: fotos.filter((f) => f.actividad_id === t.id),
          atraso_pendiente: atraso ? atraso.id : null,
          ausencia_que_afecta: ausenciaQueAfecta(t, suyasAusencias, ahora),
        };
      });
      const suyos = periodosRecientes.filter((p) => p.usuario_id === operario.id);
      const ausenciaActual = ausenciasDominio.vigente(suyasAusencias, ahora);
      const disponibilidad = cumplimiento.disponibilidad(todas, {
        ahora,
        ausente: Boolean(ausenciaActual),
      });
      disponibilidad.ausencia = ausenciaActual
        ? { tipo: ausenciaActual.tipo, hasta: ausenciaActual.hasta }
        : null;
      // La tarea en curso de otra etapa no se muestra a quien solo ve sus etapas.
      if (
        disponibilidad.tarea_actual &&
        !visibles.some((t) => t.id === disponibilidad.tarea_actual.id)
      ) {
        disponibilidad.tarea_actual = null;
      }
      const fila = {
        ...operario,
        ...contar(visibles),
        novedades_abiertas: completo ? novedadesAbiertas[operario.id] || 0 : undefined,
        disponibilidad,
        ocupado_hasta: cumplimiento.ocupadoHasta(todas, { ahora, ausencias: intervalos }),
        carga_7_dias: cumplimiento.cargaSieteDias(todas, { ahora, ausencias: intervalos }),
        tareas: visibles,
      };
      if (completo) {
        Object.assign(fila, {
          minutos_hoy: minutosEnIntervalo(suyos, desdeHoy, ahora),
          minutos_semana: minutosEnIntervalo(suyos, desdeSemana, ahora),
          meta_hoy: jornada.esDiaLaboral(jornada.hoyClave(ahora)) ? jornada.MINUTOS_DIA : 0,
          meta_semana: jornada.MINUTOS_SEMANA,
          ultimo_registro: ultimos[operario.id] || null,
          indicadores: indicadores[operario.id],
        });
      } else {
        delete fila.novedades_abiertas;
      }
      return fila;
    })
    // Quien ve solo sus etapas ve solo a los operarios que tienen tareas en ellas.
    .filter((fila) => completo || fila.tareas.length > 0);

  return {
    alcance,
    periodo: elPeriodo,
    desde: jornada.claveDia(desdePeriodo),
    jornada: {
      tramos: jornada.TRAMOS,
      minutos_dia: jornada.MINUTOS_DIA,
      minutos_semana: jornada.MINUTOS_SEMANA,
    },
    cargos_operarios: CARGOS_OPERARIOS,
    alertas: alertas(
      filas,
      alertasPorDecidir({ atrasos, correcciones, ausencias: ausenciasPorDecidir })
    ),
    puede_gestionar_ausencias: tienePermiso(usuario, ausenciasDominio.PERMISO_AUSENCIAS),
    operarios: filas,
    por_asignar: porAsignar,
  };
}

// Operarios para el diálogo Asignar o Reasignar: con su disponibilidad y "ocupado hasta".
async function listarAsignables(pool, usuarioId, { ahora = new Date() } = {}) {
  await exigirAlcance(pool, usuarioId);
  const operarios = await listarOperariosActivos(pool);
  const ids = operarios.map((o) => o.id);
  const ausencias = await ausenciasPorOperario(pool, ids, ahora, ahora);
  const tareas = await tareasAbiertas(pool, ids, ahora, ausencias);
  return operarios.map((operario) => {
    const suyas = tareas.filter((t) => t.responsable_id === operario.id);
    const filas = (ausencias[operario.id] && ausencias[operario.id].filas) || [];
    const actual = ausenciasDominio.vigente(filas, ahora);
    const disponibilidad = cumplimiento.disponibilidad(suyas, { ahora, ausente: Boolean(actual) });
    return {
      ...operario,
      disponibilidad: {
        clave: disponibilidad.clave,
        texto: disponibilidad.texto,
        ausente_hasta: actual ? actual.hasta : null,
      },
      ocupado_hasta: cumplimiento.ocupadoHasta(suyas, {
        ahora,
        ausencias: intervalosDe(ausencias, operario.id),
      }),
      tareas_abiertas: suyas.filter((t) => t.estado_operario !== "suspendida").length,
    };
  });
}

// Novedades de la pestaña Novedades: todas con alcance completo; si no, las de sus etapas.
async function filtrarNovedades(pool, usuarioId, novedades) {
  const { alcance, etapas } = await exigirAlcance(pool, usuarioId);
  if (alcance === "completo") return novedades;
  return novedades.filter(enEtapas(etapas));
}

// Foto de una tarea para el panel (miniatura), con el mismo alcance que el panel.
async function descargarFotoDeTarea(pool, actividadId, archivoId, usuarioId) {
  const { alcance, etapas } = await exigirAlcance(pool, usuarioId);
  const actividad = await proyectoActividadesRepositorio.obtenerPorId(pool, actividadId);
  if (!actividad) throw new ErrorActividadNoEncontrada();
  if (alcance !== "completo" && !enEtapas(etapas)(actividad)) {
    throw new ErrorSinPermiso(MENSAJE_SIN_PANEL);
  }
  const archivo = await archivosAdjuntosRepositorio.obtenerPorId(pool, archivoId);
  if (
    !archivo ||
    archivo.deleted_at ||
    archivo.tabla !== "proyecto_actividades" ||
    archivo.registro_id !== actividadId
  ) {
    throw new ErrorArchivoNoEncontrado();
  }
  const contenido = await archivosDrive.descargarArchivo(archivo.drive_file_id);
  return { archivo, contenido };
}

// Ventana de la actividad en la ficha del proyecto: tiempo trabajado (periodos) y novedades.
async function resumenActividad(pool, actividadId, { ahora = new Date() } = {}) {
  const actividad = await proyectoActividadesRepositorio.obtenerPorId(pool, actividadId);
  if (!actividad) throw new ErrorActividadNoEncontrada();
  const periodos = await periodosTrabajoRepositorio.listarPorActividad(pool, actividadId);
  const novedades = await novedadesRepositorio.listarPorActividad(pool, actividadId);
  return {
    tiempo_estimado_min: actividad.tiempo_estimado_min,
    minutos_trabajados: minutosTrabajados(periodos, ahora),
    periodos,
    novedades,
  };
}

module.exports = {
  obtenerAlcance,
  obtenerTablero,
  listarOperariosActivos,
  listarAsignables,
  filtrarNovedades,
  filtrarPorAlcance: filtrarNovedades,
  descargarFotoDeTarea,
  resumenActividad,
};
