// Tiempo trabajado de una actividad (Fase 8a): la suma de sus periodos de trabajo (Iniciar y
// Pausar). Es la base del costo de mano de obra (Fase 8b).
//
// Sin conexión, el celular guarda la hora en que el operario tocó el botón (registrado_en) y
// la envía después. Esa hora se acepta acotada:
//  - nunca en el futuro (el reloj del celular puede estar adelantado): se toma la hora actual;
//  - nunca antes de MAX_DIAS_SIN_CONEXION días;
//  - nunca antes del fin del último periodo (no se cruzan) ni, al pausar, antes del inicio.

const MAX_DIAS_SIN_CONEXION = 7;
const DIA_MS = 24 * 60 * 60 * 1000;

function aFecha(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const fecha = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

// La hora que se guarda para un registro enviado con `registrado` (o sin ella: ahora).
// `desde`: lo más temprano que puede ser (fin del último periodo o inicio del abierto).
function horaAceptada(registrado, { ahora = new Date(), desde = null } = {}) {
  const pedida = aFecha(registrado) || ahora;
  const minimo = new Date(
    Math.max(ahora.getTime() - MAX_DIAS_SIN_CONEXION * DIA_MS, aFecha(desde)?.getTime() || 0)
  );
  if (pedida > ahora) return new Date(ahora.getTime());
  if (pedida < minimo) return new Date(Math.min(minimo.getTime(), ahora.getTime()));
  return pedida;
}

// Minutos de una lista de periodos { inicio, fin }; el abierto (sin fin) corre hasta `ahora`.
function minutosTrabajados(periodos, ahora = new Date()) {
  const ms = (periodos || []).reduce((total, p) => {
    const inicio = aFecha(p.inicio);
    if (!inicio) return total;
    const fin = aFecha(p.fin) || ahora;
    return total + Math.max(0, fin - inicio);
  }, 0);
  return Math.round(ms / 60000);
}

// Minutos de los periodos que caen dentro de [desde, ahora] (horas de hoy o de la semana).
function minutosEnIntervalo(periodos, desde, ahora = new Date()) {
  const recortados = (periodos || []).map((p) => {
    const inicio = aFecha(p.inicio);
    const fin = aFecha(p.fin) || ahora;
    return { inicio: inicio && inicio < desde ? desde : inicio, fin: fin > ahora ? ahora : fin };
  });
  return minutosTrabajados(
    recortados.filter((p) => p.inicio && p.fin > p.inicio),
    ahora
  );
}

// Colombia está en UTC−5 todo el año: su medianoche es las 05:00 UTC.
const FORMATO_DIA_COLOMBIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Bogota",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function inicioDiaColombia(ahora = new Date()) {
  const partes = Object.fromEntries(
    FORMATO_DIA_COLOMBIA.formatToParts(ahora).map((p) => [p.type, p.value])
  );
  return new Date(Date.UTC(Number(partes.year), Number(partes.month) - 1, Number(partes.day), 5));
}

// El lunes de esta semana a la medianoche de Colombia.
function inicioSemanaColombia(ahora = new Date()) {
  const dia = inicioDiaColombia(ahora);
  const diasDesdeLunes = (new Date(dia.getTime() - 5 * 3600000).getUTCDay() + 6) % 7;
  return new Date(dia.getTime() - diasDesdeLunes * DIA_MS);
}

// "2 h 05 min", "45 min" o "0 min".
function textoMinutos(minutos) {
  const total = Math.max(0, Math.round(Number(minutos) || 0));
  const horas = Math.floor(total / 60);
  const resto = total % 60;
  if (!horas) return `${resto} min`;
  return `${horas} h ${String(resto).padStart(2, "0")} min`;
}

module.exports = {
  MAX_DIAS_SIN_CONEXION,
  horaAceptada,
  minutosTrabajados,
  minutosEnIntervalo,
  inicioDiaColombia,
  inicioSemanaColombia,
  textoMinutos,
};
