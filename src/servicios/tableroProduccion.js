// Tablero de Producción (Fase 8a): por operario, sus tareas en curso, en pausa, pendientes,
// vencidas y por aprobar, y las horas trabajadas hoy y en la semana; y "Por asignar": las
// actividades de la etapa actual de los proyectos activos que no tienen responsable.
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const novedadesRepositorio = require("../repositorios/novedadesRepositorio");
const { CARGOS_OPERARIOS, esOperario } = require("../dominio/operarios");
const {
  minutosTrabajados,
  minutosEnIntervalo,
  inicioDiaColombia,
  inicioSemanaColombia,
} = require("../dominio/tiempoTrabajado");
const { estadoOperario } = require("./produccionOperario");
const proyectoActividadesRepositorio = require("../repositorios/proyectoActividadesRepositorio");
const { ErrorActividadNoEncontrada } = require("../dominio/erroresProyectoActividades");

// Operarios activos (id, nombre y cargo; sin correo ni documento): para asignar.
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

async function obtenerTablero(pool, { ahora = new Date() } = {}) {
  const operarios = await listarOperariosActivos(pool);
  const ids = operarios.map((o) => o.id);
  const desdeSemana = inicioSemanaColombia(ahora);
  const desdeHoy = inicioDiaColombia(ahora);
  // Una consulta tras otra (no en paralelo): cada pedido usa una sola conexión.
  const abiertas = await produccionRepositorio.listarAbiertasDeResponsables(pool, ids);
  const periodos = await periodosTrabajoRepositorio.listarDesde(pool, desdeSemana);
  const novedadesAbiertas = await novedadesRepositorio.contarAbiertasPorUsuario(pool);
  const porAsignar = await produccionRepositorio.listarPorAsignar(pool);
  const periodosDeTareas = await periodosTrabajoRepositorio.listarPorActividades(
    pool,
    abiertas.map((t) => t.id)
  );
  const tareas = abiertas.map((t) => ({
    ...t,
    estado_operario: estadoOperario(t),
    minutos_trabajados: minutosTrabajados(
      periodosDeTareas.filter((p) => p.actividad_id === t.id),
      ahora
    ),
  }));

  return {
    cargos_operarios: CARGOS_OPERARIOS,
    operarios: operarios.map((operario) => {
      const suyas = tareas.filter((t) => t.responsable_id === operario.id);
      const suyos = periodos.filter((p) => p.usuario_id === operario.id);
      return {
        ...operario,
        ...contar(suyas),
        novedades_abiertas: novedadesAbiertas[operario.id] || 0,
        minutos_hoy: minutosEnIntervalo(suyos, desdeHoy, ahora),
        minutos_semana: minutosEnIntervalo(suyos, desdeSemana, ahora),
        tareas: suyas,
      };
    }),
    por_asignar: porAsignar,
  };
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

module.exports = { obtenerTablero, listarOperariosActivos, resumenActividad };
