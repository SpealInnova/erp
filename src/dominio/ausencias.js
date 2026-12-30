// Ausencias de los operarios (Fase 8a-3, decisiones del usuario del 2026-12-29).
//
// - El operario avisa "No disponible" desde el celular (origen 'solicitud', queda solicitada) y la
//   deciden los supervisores de producción, Talento Humano o SST (permiso gestionar_ausencias).
//   Ellos también la registran directamente (origen 'registro', queda aprobada) y la anulan.
// - Solo las aprobadas cuentan: descuentan la capacidad del operario (disponibilidad, ocupado
//   hasta, carga de 7 días y utilización).
// - El soporte (foto o PDF, archivos_adjuntos con la tabla 'ausencias') lo ven solo el operario,
//   Talento Humano y SST: puede tener datos médicos. Por eso no se pide ni se escribe el
//   diagnóstico.
const { normalizarCargo } = require("./permisos");
const jornada = require("./jornadaLaboral");

const TIPOS_AUSENCIA = {
  vacaciones: "Vacaciones",
  incapacidad: "Incapacidad",
  cita_medica: "Cita médica",
  calamidad: "Calamidad doméstica",
  permiso: "Permiso",
  capacitacion: "Capacitación",
  otra: "Otra",
};

const ESTADOS_AUSENCIA = {
  solicitada: "Por decidir",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  anulada: "Anulada",
};

const PERMISO_AUSENCIAS = "gestionar_ausencias";
const CARGO_TALENTO_HUMANO = "Coordinador de Talento Humano";
const CARGO_SST = "Jefe Sistema Integrado De Gestion";
// Quienes ven el soporte, además del propio operario.
const CARGOS_SOPORTE = [CARGO_TALENTO_HUMANO, CARGO_SST];

const MIN_JUSTIFICACION = 10;
// El operario avisa hasta 7 días hacia atrás (como los demás registros del celular); para algo
// anterior, lo registra Talento Humano.
const DIAS_ATRAS_SOLICITUD = 7;
const MAX_DIAS = 366;
const DIA_MS = 24 * 60 * 60 * 1000;

const AVISO_DIAGNOSTICO =
  "No escribas diagnósticos: el soporte médico lo ven solo Talento Humano y SST.";

const NORMALIZADOS_SOPORTE = CARGOS_SOPORTE.map(normalizarCargo);

function esActivo(usuario) {
  return Boolean(usuario) && usuario.activo !== 0 && usuario.activo !== false;
}

// El soporte lo ven el operario de la ausencia, Talento Humano y SST.
function puedeVerSoporte(usuario, ausencia) {
  if (!esActivo(usuario) || !ausencia) return false;
  if (Number(usuario.id) === Number(ausencia.usuario_id)) return true;
  return NORMALIZADOS_SOPORTE.includes(normalizarCargo(usuario.cargo));
}

function fecha(valor) {
  if (!valor) return null;
  const d = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Lo que falta o no cuadra (lista vacía si está bien). origen: 'solicitud' o 'registro'.
function problemasAusencia(datos, { ahora = new Date(), origen = "solicitud" } = {}) {
  const problemas = [];
  if (!TIPOS_AUSENCIA[datos.tipo]) problemas.push("Elige el tipo de ausencia.");
  const desde = fecha(datos.desde);
  const hasta = fecha(datos.hasta);
  if (!desde || !hasta) problemas.push("Indica desde cuándo y hasta cuándo.");
  else {
    if (hasta <= desde) problemas.push("La hora de fin debe ser posterior a la de inicio.");
    if (hasta - desde > MAX_DIAS * DIA_MS) {
      problemas.push(`Una ausencia no puede pasar de ${MAX_DIAS} días.`);
    }
    if (origen === "solicitud") {
      const limite = jornada.inicioDia(
        jornada.sumarDias(jornada.hoyClave(ahora), -DIAS_ATRAS_SOLICITUD)
      );
      if (desde < limite) {
        problemas.push(
          `Desde el celular se avisa hasta ${DIAS_ATRAS_SOLICITUD} días atrás: para algo anterior, pídeselo a Talento Humano.`
        );
      }
    }
  }
  if (String(datos.justificacion || "").trim().length < MIN_JUSTIFICACION) {
    problemas.push(`Escribe la justificación (al menos ${MIN_JUSTIFICACION} caracteres).`);
  }
  return problemas;
}

// Intervalos { desde, hasta } de las ausencias aprobadas, para la jornada (jornadaLaboral.js).
function intervalosAprobados(ausencias) {
  return (ausencias || [])
    .filter((a) => a.estado === "aprobada" && !a.deleted_at)
    .map((a) => ({ desde: new Date(a.desde), hasta: new Date(a.hasta) }));
}

// La ausencia aprobada que cubre el instante, o null.
function vigente(ausencias, instante = new Date()) {
  const t = new Date(instante).getTime();
  return (
    (ausencias || []).find(
      (a) =>
        a.estado === "aprobada" &&
        !a.deleted_at &&
        new Date(a.desde).getTime() <= t &&
        t < new Date(a.hasta).getTime()
    ) || null
  );
}

// Si la ausencia toca la fecha de fin de la tarea (o los días anteriores desde hoy): la tarea
// queda afectada y el supervisor decide si la reasigna, la aplaza o la suspende.
function afectaTarea(ausencia, tarea, { ahora = new Date() } = {}) {
  if (!tarea.fecha_fin || ausencia.estado !== "aprobada") return false;
  const fin = jornada.finDeJornada(String(tarea.fecha_fin).slice(0, 10));
  return new Date(ausencia.desde) < fin && new Date(ausencia.hasta) > new Date(ahora);
}

module.exports = {
  TIPOS_AUSENCIA,
  ESTADOS_AUSENCIA,
  PERMISO_AUSENCIAS,
  CARGO_TALENTO_HUMANO,
  CARGO_SST,
  CARGOS_SOPORTE,
  MIN_JUSTIFICACION,
  DIAS_ATRAS_SOLICITUD,
  AVISO_DIAGNOSTICO,
  puedeVerSoporte,
  problemasAusencia,
  intervalosAprobados,
  vigente,
  afectaTarea,
};
