// Jornada laboral de los operarios (Fase 8a-2, decisión del usuario del 2026-12-29): igual para
// todos, de lunes a viernes, de 7:30 a 12:00 y de 14:00 a 17:30 (almuerzo de 12:00 a 14:00).
// Son 8 h al día y 40 h a la semana. Los festivos de Colombia no son laborables: se calculan
// (Ley 51 de 1983), no se cargan.
//
// Todo se mide en la hora de Colombia (UTC−5 todo el año), sin importar la zona del servidor.
// Un "día" es su clave 'AAAA-MM-DD' en Colombia; los instantes son objetos Date.

const DESFASE_MS = 5 * 60 * 60 * 1000;
const MINUTO_MS = 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

// Tramos de la jornada, en minutos desde la medianoche.
const TRAMOS = [
  [7 * 60 + 30, 12 * 60],
  [14 * 60, 17 * 60 + 30],
];
const INICIO_JORNADA = TRAMOS[0][0];
const FIN_JORNADA = TRAMOS[TRAMOS.length - 1][1];
const MINUTOS_DIA = TRAMOS.reduce((total, [a, b]) => total + (b - a), 0);
const DIAS_LABORABLES = [1, 2, 3, 4, 5]; // lunes a viernes
const MINUTOS_SEMANA = MINUTOS_DIA * DIAS_LABORABLES.length;

// Tope de días que se recorren (p. ej. una ausencia muy larga): evita ciclos sin fin.
const MAX_DIAS = 400;

// --- Días ---
function claveDia(instante) {
  return new Date(new Date(instante).getTime() - DESFASE_MS).toISOString().slice(0, 10);
}

function hoyClave(ahora = new Date()) {
  return claveDia(ahora);
}

// Medianoche de Colombia de ese día.
function inicioDia(clave) {
  return new Date(Date.parse(`${clave}T00:00:00Z`) + DESFASE_MS);
}

function instanteEn(clave, minutos) {
  return new Date(inicioDia(clave).getTime() + minutos * MINUTO_MS);
}

function sumarDias(clave, dias) {
  return new Date(Date.parse(`${clave}T00:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);
}

// 0 = domingo … 6 = sábado.
function diaSemana(clave) {
  return new Date(`${clave}T00:00:00Z`).getUTCDay();
}

// Minutos desde la medianoche de Colombia.
function minutoDelDia(instante) {
  const t = new Date(instante).getTime() - DESFASE_MS;
  return Math.floor((((t % DIA_MS) + DIA_MS) % DIA_MS) / MINUTO_MS);
}

// --- Festivos de Colombia (Ley 51 de 1983) ---
function aClave(fecha) {
  return fecha.toISOString().slice(0, 10);
}

function fechaUTC(anio, mes, dia) {
  return new Date(Date.UTC(anio, mes - 1, dia));
}

// Domingo de Pascua (algoritmo anónimo gregoriano).
function pascua(anio) {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return fechaUTC(anio, mes, dia);
}

// El festivo que no cae en lunes se pasa al lunes siguiente.
function alLunes(fecha) {
  const dias = (8 - fecha.getUTCDay()) % 7;
  return new Date(fecha.getTime() + dias * DIA_MS);
}

function masDias(fecha, dias) {
  return new Date(fecha.getTime() + dias * DIA_MS);
}

const FIJOS = [
  [1, 1], // Año Nuevo
  [5, 1], // Día del Trabajo
  [7, 20], // Independencia
  [8, 7], // Batalla de Boyacá
  [12, 8], // Inmaculada Concepción
  [12, 25], // Navidad
];
const TRASLADABLES = [
  [1, 6], // Reyes Magos
  [3, 19], // San José
  [6, 29], // San Pedro y San Pablo
  [8, 15], // Asunción
  [10, 12], // Día de la Raza
  [11, 1], // Todos los Santos
  [11, 11], // Independencia de Cartagena
];

const festivosPorAnio = new Map();

function festivosDe(anio) {
  if (!festivosPorAnio.has(anio)) {
    const p = pascua(anio);
    const fechas = [
      ...FIJOS.map(([mes, dia]) => fechaUTC(anio, mes, dia)),
      ...TRASLADABLES.map(([mes, dia]) => alLunes(fechaUTC(anio, mes, dia))),
      masDias(p, -3), // Jueves Santo
      masDias(p, -2), // Viernes Santo
      masDias(p, 43), // Ascensión del Señor (lunes)
      masDias(p, 64), // Corpus Christi (lunes)
      masDias(p, 71), // Sagrado Corazón (lunes)
    ];
    festivosPorAnio.set(anio, new Set(fechas.map(aClave)));
  }
  return festivosPorAnio.get(anio);
}

function esFestivo(clave) {
  return festivosDe(Number(clave.slice(0, 4))).has(clave);
}

function esDiaLaboral(clave) {
  return DIAS_LABORABLES.includes(diaSemana(clave)) && !esFestivo(clave);
}

// --- Intervalos [inicio, fin] en milisegundos ---
function aMs(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const t = new Date(valor).getTime();
  return Number.isNaN(t) ? null : t;
}

// Quita de los intervalos las partes que caen en las ausencias ({ desde, hasta }).
function restarAusencias(intervalos, ausencias = []) {
  let resultado = intervalos;
  for (const ausencia of ausencias || []) {
    const a = aMs(ausencia.desde);
    const b = aMs(ausencia.hasta);
    if (a === null || b === null || b <= a) continue;
    resultado = resultado.flatMap(([x, y]) => {
      if (b <= x || a >= y) return [[x, y]];
      const partes = [];
      if (a > x) partes.push([x, a]);
      if (b < y) partes.push([b, y]);
      return partes;
    });
  }
  return resultado;
}

// Tramos de jornada de un día laborable.
function tramosDelDia(clave) {
  if (!esDiaLaboral(clave)) return [];
  return TRAMOS.map(([a, b]) => [instanteEn(clave, a).getTime(), instanteEn(clave, b).getTime()]);
}

// Los tramos de jornada dentro de [desde, hasta], sin las ausencias.
function intervalosLaborables(desde, hasta, ausencias = []) {
  const inicio = aMs(desde);
  const fin = aMs(hasta);
  if (inicio === null || fin === null || fin <= inicio) return [];
  const intervalos = [];
  let clave = claveDia(inicio);
  const ultima = claveDia(fin);
  for (let n = 0; n <= MAX_DIAS && clave <= ultima; n += 1, clave = sumarDias(clave, 1)) {
    for (const [a, b] of tramosDelDia(clave)) {
      const x = Math.max(a, inicio);
      const y = Math.min(b, fin);
      if (y > x) intervalos.push([x, y]);
    }
  }
  return restarAusencias(intervalos, ausencias);
}

function sumaMinutos(intervalos) {
  const ms = intervalos.reduce((total, [a, b]) => total + Math.max(0, b - a), 0);
  return Math.round(ms / MINUTO_MS);
}

function minutosLaborables(desde, hasta, ausencias = []) {
  return sumaMinutos(intervalosLaborables(desde, hasta, ausencias));
}

// El instante en que se completan `minutos` laborables contados desde `desde` (sin las
// ausencias). Con 0 minutos devuelve `desde`; si no alcanza en MAX_DIAS días, null.
function sumarMinutosLaborables(desde, minutos, ausencias = []) {
  const inicio = aMs(desde);
  if (inicio === null) return null;
  let faltan = Math.max(0, Number(minutos) || 0) * MINUTO_MS;
  if (!faltan) return new Date(inicio);
  let clave = claveDia(inicio);
  for (let n = 0; n <= MAX_DIAS; n += 1, clave = sumarDias(clave, 1)) {
    const tramos = restarAusencias(
      tramosDelDia(clave)
        .map(([a, b]) => [Math.max(a, inicio), b])
        .filter(([a, b]) => b > a),
      ausencias
    );
    for (const [a, b] of tramos) {
      if (b - a >= faltan) return new Date(a + faltan);
      faltan -= b - a;
    }
  }
  return null;
}

// 17:30 de ese día.
function finDeJornada(clave) {
  return instanteEn(clave, FIN_JORNADA);
}

// Dentro de un tramo de la jornada (el almuerzo no cuenta).
function enJornada(instante) {
  const clave = claveDia(instante);
  if (!esDiaLaboral(clave)) return false;
  const minuto = minutoDelDia(instante);
  return TRAMOS.some(([a, b]) => minuto >= a && minuto < b);
}

// En el almuerzo de un día laborable.
function enAlmuerzo(instante) {
  const clave = claveDia(instante);
  if (!esDiaLaboral(clave)) return false;
  const minuto = minutoDelDia(instante);
  return TRAMOS.slice(1).some(([a], i) => minuto >= TRAMOS[i][1] && minuto < a);
}

// Fuera del horario de trabajo: un día no laborable, antes de las 7:30 o desde las 17:30. El
// almuerzo no cuenta (un periodo abierto al mediodía no es un olvido).
function fueraDeHorario(instante) {
  const clave = claveDia(instante);
  if (!esDiaLaboral(clave)) return true;
  const minuto = minutoDelDia(instante);
  return minuto < INICIO_JORNADA || minuto >= FIN_JORNADA;
}

// --- Periodos de trabajo ({ inicio, fin }; el abierto corre hasta `ahora`) ---
function intervalosDePeriodos(periodos, { desde = null, hasta = null, ahora = new Date() } = {}) {
  const tope = aMs(hasta) ?? aMs(ahora);
  const piso = aMs(desde);
  return (periodos || [])
    .map((p) => {
      const a = aMs(p.inicio);
      const b = aMs(p.fin) ?? aMs(ahora);
      if (a === null || b === null) return null;
      return [piso === null ? a : Math.max(a, piso), Math.min(b, tope)];
    })
    .filter((par) => par && par[1] > par[0]);
}

// Minutos trabajados dentro de la jornada (para la utilización).
function minutosDentroDeJornada(periodos, opciones = {}) {
  const intervalos = intervalosDePeriodos(periodos, opciones);
  return intervalos.reduce(
    (total, [a, b]) => total + minutosLaborables(new Date(a), new Date(b)),
    0
  );
}

// Minutos trabajados fuera de la jornada (posibles horas extra): almuerzo, antes de las 7:30,
// después de las 17:30, fines de semana y festivos.
function minutosFueraDeJornada(periodos, opciones = {}) {
  const intervalos = intervalosDePeriodos(periodos, opciones);
  return intervalos.reduce(
    (total, [a, b]) =>
      total +
      Math.max(0, Math.round((b - a) / MINUTO_MS) - minutosLaborables(new Date(a), new Date(b))),
    0
  );
}

module.exports = {
  TRAMOS,
  INICIO_JORNADA,
  FIN_JORNADA,
  MINUTOS_DIA,
  MINUTOS_SEMANA,
  claveDia,
  hoyClave,
  inicioDia,
  instanteEn,
  sumarDias,
  diaSemana,
  pascua,
  festivosDe,
  esFestivo,
  esDiaLaboral,
  intervalosLaborables,
  minutosLaborables,
  sumarMinutosLaborables,
  finDeJornada,
  enJornada,
  enAlmuerzo,
  fueraDeHorario,
  minutosDentroDeJornada,
  minutosFueraDeJornada,
};
