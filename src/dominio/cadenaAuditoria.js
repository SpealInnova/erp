const crypto = require("crypto");

/* Cadena de integridad de la auditoría (Fase 7e). Única fuente de las reglas.

   - Huella: resumen SHA-256 del contenido de un registro (tabla, registro, acción, persona y
     datos). La calcula la base con HUELLA_SQL (repositorios/cadenaAuditoriaRepositorio.js), igual
     al escribir el registro que al comprobarlo.
   - Sello: `hash` = SHA-256 de (hash del registro anterior, id, fecha y huella). `hash_anterior`
     guarda el hash del anterior: cada registro queda atado al que le precede.
   - Un registro nace con su huella en `hash` y sin `hash_anterior` (pendiente). El sellado lo
     encadena cuando ya quedó confirmado en la base.
   - La cadena empieza en el registro "Inicio de la cadena" que deja la migración 138. Después van
     los registros que ya existían y luego los nuevos, en el orden en que se sellan.

   Detecta que alguien cambie, borre o agregue registros directo en la base. No detecta que se
   borren los últimos registros ni que se rehaga la cadena completa: para eso está el sello anotado
   en la prueba de recuperación (docs/COPIAS_DE_SEGURIDAD.md). */

// hash_anterior del primer registro de la cadena.
const INICIO = "0".repeat(64);

// Cómo se dice cada problema a quien revisa.
const PROBLEMAS = {
  sin_inicio: () => "No está el registro con el que empieza la cadena.",
  alterado: (id) => `El registro ${id} cambió después de sellarse.`,
  eslabon: (id) => `Falta el registro que iba antes del ${id}: se borró o le cambiaron el sello.`,
  ajeno: (id) => `El registro ${id} no lo escribió el ERP, o cambió antes de sellarse.`,
};

const sha256 = (texto) => crypto.createHash("sha256").update(texto, "utf8").digest("hex");

function hashDe(hashAnterior, { id, creado_en: creadoEn, huella }) {
  return sha256([hashAnterior, id, creadoEn, huella].join("|"));
}

// Sellos de un lote de registros, uno detrás del otro, a partir del último de la cadena.
function encadenar(ultimoHash, filas) {
  let anterior = ultimoHash || INICIO;
  return filas.map((fila) => {
    const hash = hashDe(anterior, fila);
    const eslabon = { id: fila.id, hash_anterior: anterior, hash };
    anterior = hash;
    return eslabon;
  });
}

// Un registro sin sellar es normal si trae su huella (se sella en el siguiente minuto) o si es
// anterior al inicio de la cadena y aún no le llega el turno.
function esPendiente(fila, inicioId) {
  if (fila.hash === null) return fila.id < inicioId;
  return fila.hash === fila.huella;
}

// Revisa la cadena completa. filas: todos los registros (id, creado_en, hash_anterior, hash y
// huella recalculada); inicioId: el registro con el que empieza, o null si no está.
function verificarCadena(filas, inicioId) {
  const problemas = [];
  const anotar = (tipo, id = null) =>
    problemas.push({ tipo, registro: id, mensaje: PROBLEMAS[tipo](id) });
  const inicio = filas.find((f) => f.id === inicioId) || null;
  if (!inicio) anotar("sin_inicio");

  const hashes = new Set(filas.filter((f) => f.hash_anterior !== null).map((f) => f.hash));
  const conSiguiente = new Set(filas.map((f) => f.hash_anterior));
  let sellados = 0;
  let pendientes = 0;
  let ultimo = null;
  for (const fila of filas) {
    if (fila.hash_anterior === null) {
      if (esPendiente(fila, inicioId)) pendientes += 1;
      else anotar("ajeno", fila.id);
      continue;
    }
    sellados += 1;
    if (!conSiguiente.has(fila.hash)) ultimo = { registro: fila.id, hash: fila.hash };
    const esInicio = fila.id === inicioId && fila.hash_anterior === INICIO;
    if (hashDe(fila.hash_anterior, fila) !== fila.hash) anotar("alterado", fila.id);
    else if (!esInicio && !hashes.has(fila.hash_anterior)) anotar("eslabon", fila.id);
  }
  return {
    estado: problemas.length ? "rota" : "integra",
    desde: inicio ? inicio.creado_en : null,
    sellados,
    pendientes,
    ultimo,
    problemas,
  };
}

module.exports = { INICIO, hashDe, encadenar, verificarCadena };
