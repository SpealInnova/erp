// Avisos automáticos de Producción (Fase 8a-2, decisión del usuario del 2026-12-29): un periodo
// de trabajo que sigue abierto fuera del horario (después de las 17:30, antes de las 7:30 o en un
// día no laborable) o desde otro día es un posible olvido. El ERP solo avisa al operario y a los
// supervisores de producción; nunca cierra el periodo (lo pausa el operario).
//
// Fase 8a-3: el día en que una tarea suspendida se retoma (suspendida_hasta = hoy), aviso al
// operario responsable y a quien la suspendió, una vez.
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const notificacionesRepositorio = require("../repositorios/notificacionesRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const notificaciones = require("./notificaciones");
const jornada = require("../dominio/jornadaLaboral");
const { idsSupervisores } = require("../dominio/asignacionOperarios");

const TIPO = "periodo_abierto";
const TIPO_REANUDACION = "tarea_reanudada";
// Un aviso por tarea y destinatario al día: si sigue abierto al otro día, se recuerda otra vez.
const VIGENCIA_DIAS = 1;
const DIEZ_MINUTOS_MS = 10 * 60 * 1000;
const LARGO_DESCRIPCION = 100; // notificaciones.mensaje es VARCHAR(255)

const FORMATO = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function corta(texto) {
  return texto.length > LARGO_DESCRIPCION ? `${texto.slice(0, LARGO_DESCRIPCION - 1)}…` : texto;
}

function olvidado(periodo, ahora) {
  return (
    jornada.fueraDeHorario(ahora) || jornada.claveDia(periodo.inicio) < jornada.hoyClave(ahora)
  );
}

async function avisarUnaVez(pool, { usuarioId, enlace, mensaje, tipo = TIPO }) {
  const yaAvisado = await notificacionesRepositorio.existeReciente(pool, {
    usuarioId,
    tipo,
    enlace,
    dias: VIGENCIA_DIAS,
  });
  if (yaAvisado) return 0;
  // Solo en la campana del ERP: staging usa una BD con usuarios reales y no debe mandarles
  // correos automáticos.
  await notificaciones.notificar(pool, { usuarioId, tipo, mensaje, enlace });
  return 1;
}

async function avisarCadaUno(pool, destinos) {
  let creados = 0;
  for (const destino of destinos) {
    try {
      creados += await avisarUnaVez(pool, destino);
    } catch (error) {
      console.error(
        `No se pudo avisar al usuario ${destino.usuarioId} (${destino.tipo || TIPO}):`,
        error.message
      );
    }
  }
  return creados;
}

// Crea los avisos que falten. Idempotente: se puede llamar cuantas veces se quiera.
async function generarAvisosPeriodosAbiertos(pool, { ahora = new Date() } = {}) {
  const abiertos = (await periodosTrabajoRepositorio.listarAbiertosConTarea(pool)).filter((p) =>
    olvidado(p, ahora)
  );
  if (!abiertos.length) return 0;
  const supervisores = idsSupervisores(await usuariosRepositorio.listarActivosConCargo(pool));
  let creados = 0;
  for (const periodo of abiertos) {
    const desde = FORMATO.format(new Date(periodo.inicio));
    const tarea = `"${corta(periodo.descripcion)}" (${periodo.codigo_pry})`;
    const destinos = [
      {
        usuarioId: periodo.usuario_id,
        enlace: `#/produccion/tarea/${periodo.actividad_id}`,
        mensaje: `Sigue corriendo el tiempo de ${tarea} desde el ${desde}. Si ya paraste, abre la tarea y pulsa Pausar.`,
      },
      ...supervisores
        .filter((id) => id !== Number(periodo.usuario_id))
        .map((usuarioId) => ({
          usuarioId,
          enlace: `#/produccion?operario=${periodo.usuario_id}&tarea=${periodo.actividad_id}`,
          mensaje: `${periodo.usuario_nombre} tiene abierto el tiempo de ${tarea} desde el ${desde}, fuera de la jornada.`,
        })),
    ];
    creados += await avisarCadaUno(pool, destinos);
  }
  return creados;
}

// Tareas suspendidas que se retoman hoy: aviso al responsable y a quien la suspendió.
// Idempotente (un aviso por tarea y destinatario en el día).
async function generarAvisosReanudacion(pool) {
  const tareas = await produccionRepositorio.listarQueSeRetomanHoy(pool);
  let creados = 0;
  for (const tarea of tareas) {
    const texto = `"${corta(tarea.descripcion)}" (${tarea.codigo_pry})`;
    const destinos = [
      {
        tipo: TIPO_REANUDACION,
        usuarioId: tarea.responsable_id,
        enlace: `#/produccion/tarea/${tarea.id}`,
        mensaje: `Hoy se retoma la tarea ${texto}, que estaba suspendida. Ya puedes iniciarla.`,
      },
    ];
    if (tarea.suspendida_por && Number(tarea.suspendida_por) !== Number(tarea.responsable_id)) {
      destinos.push({
        tipo: TIPO_REANUDACION,
        usuarioId: tarea.suspendida_por,
        enlace: `#/produccion?operario=${tarea.responsable_id}&tarea=${tarea.id}`,
        mensaje: `Hoy se retoma la tarea ${texto}, que suspendiste.`,
      });
    }
    creados += await avisarCadaUno(pool, destinos);
  }
  return creados;
}

// Revisión periódica (la llama index.js al arrancar).
function programarAvisosProduccion(
  pool,
  { cadaMs = DIEZ_MINUTOS_MS, retrasoInicialMs = 60000 } = {}
) {
  const ejecutar = () =>
    generarAvisosPeriodosAbiertos(pool)
      .then((n) => {
        if (n > 0) console.log(`Avisos de periodos abiertos: ${n} notificaciones nuevas.`);
      })
      .catch((error) => {
        console.error("No se pudieron generar los avisos de periodos abiertos:", error.message);
      })
      .then(() => generarAvisosReanudacion(pool))
      .then((n) => {
        if (n > 0) console.log(`Avisos de tareas que se retoman: ${n} notificaciones nuevas.`);
      })
      .catch((error) => {
        console.error("No se pudieron generar los avisos de tareas que se retoman:", error.message);
      });
  const inicial = setTimeout(ejecutar, retrasoInicialMs);
  const periodico = setInterval(ejecutar, cadaMs);
  inicial.unref();
  periodico.unref();
  return () => {
    clearTimeout(inicial);
    clearInterval(periodico);
  };
}

module.exports = {
  TIPO,
  TIPO_REANUDACION,
  generarAvisosPeriodosAbiertos,
  generarAvisosReanudacion,
  programarAvisosProduccion,
};
