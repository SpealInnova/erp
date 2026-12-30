// Panel de Producción (Fase 8a y 8a-2): por operario, su disponibilidad ahora, la tarea y el
// proyecto en que trabaja, hasta cuándo está ocupado, su carga de 7 días, las horas de hoy y de
// la semana, sus indicadores del periodo (semana o mes) y sus tareas abiertas (avance, en riesgo,
// vencidas, fotos); las alertas; y "Por asignar": las actividades de la etapa actual de los
// proyectos activos que no tienen responsable.
//
// Quién ve qué (asignacionOperarios.alcanceProduccion): con ver_panel_produccion, todo; el
// responsable de una etapa, solo los operarios y tareas de sus etapas, sin indicadores ni horas
// por persona; los demás, 403.
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const novedadesRepositorio = require("../repositorios/novedadesRepositorio");
const faseResponsablesRepositorio = require("../repositorios/proyectoFaseResponsablesRepositorio");
const archivosAdjuntosRepositorio = require("../repositorios/archivosAdjuntosRepositorio");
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

// Qué ve el usuario del módulo Producción: { alcance: "completo" | "etapas" | null, etapas }.
// etapas: las (proyecto_id, fase) de proyectos activos de las que es responsable.
async function obtenerAlcance(pool, usuarioId) {
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  if (!usuario || esOperario(usuario)) return { alcance: null, etapas: [] };
  const etapas = await faseResponsablesRepositorio.listarEtapasDeUsuario(pool, usuarioId);
  return {
    alcance: alcanceProduccion(usuario, { esResponsableDeEtapa: etapas.length > 0 }),
    etapas,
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
  const cuenta = { en_curso: 0, en_pausa: 0, pendientes: 0, vencidas: 0, por_aprobar: 0 };
  for (const tarea of tareas) {
    const estado = tarea.estado_operario;
    if (estado === "en_curso") cuenta.en_curso += 1;
    if (estado === "en_pausa") cuenta.en_pausa += 1;
    if (estado === "pendiente") cuenta.pendientes += 1;
    if (estado === "por_aprobar") cuenta.por_aprobar += 1;
    if (tarea.vencida) cuenta.vencidas += 1;
  }
  return cuenta;
}

// Primer día del mes de Colombia, a la medianoche de Colombia.
function inicioMesColombia(ahora) {
  return jornada.inicioDia(`${jornada.hoyClave(ahora).slice(0, 8)}01`);
}

// Las tareas abiertas de los operarios con su estado, tiempo trabajado, avance y riesgo.
async function tareasAbiertas(pool, ids, ahora) {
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
      en_riesgo: cumplimiento.enRiesgo(tarea, { ahora }),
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

function alertas(operarios) {
  const lista = [];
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
      if (tarea.vencida && tarea.estado_operario !== "por_aprobar") {
        lista.push({ ...base, tipo: "vencida" });
      } else if (tarea.en_riesgo) {
        lista.push({ ...base, tipo: "en_riesgo" });
      }
    }
  }
  const orden = { periodo_abierto: 0, vencida: 1, en_riesgo: 2 };
  return lista.sort((a, b) => orden[a.tipo] - orden[b.tipo]);
}

// Indicadores por operario del periodo (solo con alcance completo).
async function indicadoresPorOperario(pool, ids, { desde, ahora, periodosRecientes }) {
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
      { desde, ahora }
    );
  }
  return porOperario;
}

async function obtenerTablero(pool, { usuarioId, periodo = "semana", ahora = new Date() } = {}) {
  const { alcance, etapas } = await exigirAlcance(pool, usuarioId);
  const completo = alcance === "completo";
  const elPeriodo = PERIODOS.includes(periodo) ? periodo : "semana";
  const desdeHoy = inicioDiaColombia(ahora);
  const desdeSemana = inicioSemanaColombia(ahora);
  const desdePeriodo = elPeriodo === "mes" ? inicioMesColombia(ahora) : desdeSemana;
  const desdePeriodos = desdePeriodo < desdeSemana ? desdePeriodo : desdeSemana;

  const operarios = await listarOperariosActivos(pool);
  const ids = operarios.map((o) => o.id);
  // Una consulta tras otra (no en paralelo): cada pedido usa una sola conexión.
  const tareas = await tareasAbiertas(pool, ids, ahora);
  const periodosRecientes = await periodosTrabajoRepositorio.listarDesde(pool, desdePeriodos);
  const novedadesAbiertas = await novedadesRepositorio.contarAbiertasPorUsuario(pool);
  const delAlcance = completo ? () => true : enEtapas(etapas);
  const porAsignar = (await produccionRepositorio.listarPorAsignar(pool)).filter(delAlcance);
  const fotos = await produccionRepositorio.listarFotosDeTareas(
    pool,
    tareas.filter(delAlcance).map((t) => t.id)
  );
  const indicadores = completo
    ? await indicadoresPorOperario(pool, ids, { desde: desdePeriodo, ahora, periodosRecientes })
    : {};
  const ultimos = completo ? await produccionRepositorio.ultimoRegistroPorUsuario(pool, ids) : {};

  const filas = operarios
    .map((operario) => {
      const todas = tareas.filter((t) => t.responsable_id === operario.id);
      const visibles = todas.filter(delAlcance).map((t) => ({
        ...t,
        periodo_olvidado: periodoOlvidado(t, ahora),
        fotos: fotos.filter((f) => f.actividad_id === t.id),
      }));
      const suyos = periodosRecientes.filter((p) => p.usuario_id === operario.id);
      const disponibilidad = cumplimiento.disponibilidad(todas, { ahora });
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
        ocupado_hasta: cumplimiento.ocupadoHasta(todas, { ahora }),
        carga_7_dias: cumplimiento.cargaSieteDias(todas, { ahora }),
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
    alertas: alertas(filas),
    operarios: filas,
    por_asignar: porAsignar,
  };
}

// Operarios para el diálogo Asignar o Reasignar: con su disponibilidad y "ocupado hasta".
async function listarAsignables(pool, usuarioId, { ahora = new Date() } = {}) {
  await exigirAlcance(pool, usuarioId);
  const operarios = await listarOperariosActivos(pool);
  const tareas = await tareasAbiertas(
    pool,
    operarios.map((o) => o.id),
    ahora
  );
  return operarios.map((operario) => {
    const suyas = tareas.filter((t) => t.responsable_id === operario.id);
    const disponibilidad = cumplimiento.disponibilidad(suyas, { ahora });
    return {
      ...operario,
      disponibilidad: { clave: disponibilidad.clave, texto: disponibilidad.texto },
      ocupado_hasta: cumplimiento.ocupadoHasta(suyas, { ahora }),
      tareas_abiertas: suyas.length,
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
  descargarFotoDeTarea,
  resumenActividad,
};
