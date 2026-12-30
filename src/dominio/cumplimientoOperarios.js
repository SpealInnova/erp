// Panel de cumplimiento técnico (Fase 8a-2, decisiones del usuario del 2026-12-29): la
// disponibilidad de cada operario, cuánto le falta, hasta cuándo está ocupado, qué tareas van en
// riesgo y sus indicadores. Todo se calcula con la jornada (jornadaLaboral.js) y los periodos de
// trabajo (tiempoTrabajado.js); no se guarda nada.
const jornada = require("./jornadaLaboral");

const DISPONIBILIDAD = {
  ausente: "Ausente",
  trabajando: "Trabajando",
  almuerzo: "Almuerzo",
  fuera_de_jornada: "Fuera de jornada",
  detenido: "Detenido por novedad",
  en_pausa: "En pausa",
  disponible: "Disponible",
  sin_tareas: "Sin tareas",
};

const SIETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

function porcentaje(parte, total) {
  return total > 0 ? Math.round((parte / total) * 100) : null;
}

// Finalizada o por aprobar: ya no se trabaja.
function cerrada(tarea) {
  return ["finalizada", "por_aprobar"].includes(tarea.estado_operario);
}

// Suspendida hasta una fecha (Fase 8a-3): no se trabaja, no ocupa al operario y no cuenta como
// vencida ni en riesgo.
function suspendida(tarea) {
  return tarea.estado_operario === "suspendida" || Boolean(tarea.suspendida);
}

// Las que el operario tiene por hacer: ni cerradas ni suspendidas.
function porHacer(tareas) {
  return (tareas || []).filter((t) => !cerrada(t) && !suspendida(t));
}

function estimado(tarea) {
  return Number(tarea.tiempo_estimado_min) || 0;
}

function trabajado(tarea) {
  return Number(tarea.minutos_trabajados) || 0;
}

// Lo que falta del estimado (0 si no tiene estimado o ya lo pasó).
function restante(tarea) {
  return estimado(tarea) ? Math.max(0, estimado(tarea) - trabajado(tarea)) : 0;
}

// Avance por tiempo: trabajado ÷ estimado. null sin estimado.
function avanceTarea(tarea) {
  if (!estimado(tarea)) return null;
  return {
    porcentaje: porcentaje(trabajado(tarea), estimado(tarea)),
    excedido: trabajado(tarea) > estimado(tarea),
  };
}

// En riesgo: lo que falta del estimado no cabe en las horas de jornada que quedan hasta la
// fecha de fin (a las 17:30). Una vencida no está "en riesgo": ya venció.
function enRiesgo(tarea, { ahora = new Date(), ausencias = [] } = {}) {
  if (cerrada(tarea) || suspendida(tarea) || tarea.vencida || !tarea.fecha_fin) return false;
  if (!restante(tarea)) return false;
  const limite = jornada.finDeJornada(String(tarea.fecha_fin).slice(0, 10));
  return restante(tarea) > jornada.minutosLaborables(ahora, limite, ausencias);
}

// La disponibilidad ahora: el primer caso que se cumpla. tareas: sus tareas abiertas, con
// estado_operario, trabajando_desde y novedades_detienen.
function disponibilidad(tareas, { ahora = new Date(), ausente = false } = {}) {
  const abiertas = porHacer(tareas);
  const actual = abiertas.find((t) => t.trabajando_desde) || null;
  let clave;
  if (ausente) clave = "ausente";
  else if (actual) clave = "trabajando";
  else if (jornada.enAlmuerzo(ahora)) clave = "almuerzo";
  else if (!jornada.enJornada(ahora)) clave = "fuera_de_jornada";
  else if (abiertas.some((t) => t.estado_operario === "en_pausa" && t.novedades_detienen > 0))
    clave = "detenido";
  else if (abiertas.some((t) => t.estado_operario === "en_pausa")) clave = "en_pausa";
  else if (abiertas.some((t) => t.estado_operario === "pendiente")) clave = "disponible";
  else clave = "sin_tareas";
  return {
    clave,
    texto: DISPONIBILIDAD[clave],
    // Trabajando fuera de la jornada: posible hora extra.
    fuera_de_jornada: Boolean(actual) && !jornada.enJornada(ahora),
    tarea_actual: actual
      ? {
          id: actual.id,
          proyecto_id: actual.proyecto_id,
          descripcion: actual.descripcion,
          codigo_pry: actual.codigo_pry,
          nombre_proyecto: actual.nombre_proyecto,
          desde: actual.trabajando_desde,
        }
      : null,
  };
}

// Ocupado hasta: lo que falta del estimado de sus tareas abiertas, repartido en la jornada desde
// ahora. Las tareas sin estimado se cuentan aparte.
function ocupadoHasta(tareas, { ahora = new Date(), ausencias = [] } = {}) {
  const abiertas = porHacer(tareas);
  const minutos = abiertas.reduce((total, t) => total + restante(t), 0);
  return {
    minutos_restantes: minutos,
    hasta: minutos ? jornada.sumarMinutosLaborables(ahora, minutos, ausencias) : null,
    sin_estimado: abiertas.filter((t) => !estimado(t)).length,
  };
}

// Carga de los próximos 7 días: lo que falta frente a los minutos de jornada disponibles.
function cargaSieteDias(tareas, { ahora = new Date(), ausencias = [] } = {}) {
  const abiertas = porHacer(tareas);
  const minutos = abiertas.reduce((total, t) => total + restante(t), 0);
  const capacidad = jornada.minutosLaborables(
    ahora,
    new Date(new Date(ahora).getTime() + SIETE_DIAS_MS),
    ausencias
  );
  return { minutos, capacidad, porcentaje: porcentaje(minutos, capacidad) };
}

// Tiempo detenido por novedades: desde una novedad que detiene hasta que se vuelve a iniciar la
// tarea (reanudada_en) o hasta ahora, contando solo la jornada. Por tipo.
function tiempoDetenido(novedades, { ahora = new Date(), ausencias = [] } = {}) {
  const porTipo = {};
  let total = 0;
  for (const n of novedades || []) {
    const minutos = jornada.minutosLaborables(n.registrada_en, n.reanudada_en || ahora, ausencias);
    porTipo[n.tipo] = (porTipo[n.tipo] || 0) + minutos;
    total += minutos;
  }
  return { total, por_tipo: porTipo };
}

// Indicadores de un operario en el periodo [desde, ahora]:
//  - finalizadas: las que finalizó en el periodo (completada_en, fecha_fin, estimado, trabajado);
//  - programadas: las suyas que vencían en el periodo (fecha_fin), con su estado;
//  - periodos: sus periodos de trabajo; novedades: las que detuvieron una tarea;
//  - devoluciones: críticas suyas devueltas en el periodo.
function indicadores(
  { finalizadas = [], programadas = [], periodos = [], novedades = [], devoluciones = 0 },
  { desde, ahora = new Date(), ausencias = [] }
) {
  const conFecha = finalizadas.filter((f) => f.fecha_fin);
  const aTiempo = conFecha.filter(
    (f) => jornada.claveDia(f.completada_en) <= String(f.fecha_fin).slice(0, 10)
  ).length;
  const cumplidas = programadas.filter((p) =>
    ["completada", "por_aprobar"].includes(p.estado)
  ).length;
  const medibles = finalizadas.filter((f) => estimado(f) && trabajado(f));
  const sumaEstimado = medibles.reduce((t, f) => t + estimado(f), 0);
  const sumaTrabajado = medibles.reduce((t, f) => t + trabajado(f), 0);
  const dentro = jornada.minutosDentroDeJornada(periodos, { desde, ahora });
  const laborables = jornada.minutosLaborables(desde, ahora, ausencias);
  return {
    plazo: {
      porcentaje: porcentaje(aTiempo, conFecha.length),
      a_tiempo: aTiempo,
      total: conFecha.length,
    },
    plan: {
      porcentaje: porcentaje(cumplidas, programadas.length),
      cumplidas,
      total: programadas.length,
    },
    eficiencia: {
      porcentaje: porcentaje(sumaEstimado, sumaTrabajado),
      minutos_estimados: sumaEstimado,
      minutos_trabajados: sumaTrabajado,
    },
    utilizacion: { porcentaje: porcentaje(dentro, laborables), minutos: dentro, laborables },
    minutos_fuera_jornada: jornada.minutosFueraDeJornada(periodos, { desde, ahora }),
    detenido: tiempoDetenido(novedades, { ahora, ausencias }),
    reprocesos: Number(devoluciones) || 0,
  };
}

// "Mi semana" del operario: minutos por día (de lunes a domingo) frente a la meta de la jornada,
// lo trabajado fuera de ella y lo que finalizó (a tiempo o no).
function resumenSemana({ periodos = [], finalizadas = [] }, { lunes, ahora = new Date() }) {
  const dias = Array.from({ length: 7 }, (_, i) => jornada.sumarDias(lunes, i)).map((clave) => {
    const desde = jornada.inicioDia(clave);
    const hasta = jornada.inicioDia(jornada.sumarDias(clave, 1));
    const opciones = { desde, hasta: hasta < ahora ? hasta : ahora, ahora };
    const laborable = jornada.esDiaLaboral(clave);
    return {
      dia: clave,
      laborable,
      meta: laborable ? jornada.MINUTOS_DIA : 0,
      minutos:
        desde < ahora
          ? jornada.minutosDentroDeJornada(periodos, opciones) +
            jornada.minutosFueraDeJornada(periodos, opciones)
          : 0,
      minutos_fuera_jornada: desde < ahora ? jornada.minutosFueraDeJornada(periodos, opciones) : 0,
    };
  });
  const conFecha = finalizadas.filter((f) => f.fecha_fin);
  return {
    desde: lunes,
    dias,
    minutos: dias.reduce((t, d) => t + d.minutos, 0),
    meta: dias.reduce((t, d) => t + d.meta, 0),
    minutos_fuera_jornada: dias.reduce((t, d) => t + d.minutos_fuera_jornada, 0),
    finalizadas: finalizadas.length,
    a_tiempo: conFecha.filter(
      (f) => jornada.claveDia(f.completada_en) <= String(f.fecha_fin).slice(0, 10)
    ).length,
  };
}

module.exports = {
  DISPONIBILIDAD,
  porcentaje,
  restante,
  avanceTarea,
  suspendida,
  enRiesgo,
  disponibilidad,
  ocupadoHasta,
  cargaSieteDias,
  tiempoDetenido,
  indicadores,
  resumenSemana,
};
