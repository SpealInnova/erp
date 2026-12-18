const repositorio = require("../repositorios/cadenaAuditoriaRepositorio");
const { encadenar, verificarCadena } = require("../dominio/cadenaAuditoria");
const { enTransaccion } = require("./transaccion");
const { exigirPermiso } = require("./autorizacion");

/* Integridad de la auditoría (Fase 7e; reglas en dominio/cadenaAuditoria.js).

   El sellado va aparte de la escritura: si cada cambio tuviera que esperar el hash del anterior,
   dos personas trabajando a la vez se bloquearían. El registro nace con su huella y el servidor
   lo encadena en el siguiente minuto. */

const LOTE = 500;
const CADA_MS = 60 * 1000;
const RETRASO_INICIAL_MS = 5000;
const PROBLEMAS_VISIBLES = 20;

// Encadena lo pendiente, por lotes. Devuelve cuántos registros selló.
async function sellarPendientes(pool, { lote = LOTE } = {}) {
  const inicioId = await repositorio.idInicio(pool);
  if (inicioId === null) return 0;
  let sellados = 0;
  let deEsteLote;
  do {
    deEsteLote = await enTransaccion(pool, async (conexion) => {
      await repositorio.bloquearInicio(conexion, inicioId);
      const ultimo = await repositorio.ultimoHash(conexion);
      const filas = [];
      if (ultimo === null) {
        const inicio = await repositorio.inicioPendiente(conexion, inicioId);
        if (!inicio) return 0; // el inicio no cuadra: lo dice la verificación
        filas.push(inicio);
      }
      filas.push(...(await repositorio.pendientes(conexion, inicioId, lote)));
      for (const eslabon of encadenar(ultimo, filas)) await repositorio.sellar(conexion, eslabon);
      return filas.length;
    });
    sellados += deEsteLote;
  } while (deEsteLote >= lote);
  return sellados;
}

// Solo lectura. La usan la pantalla de Auditoría y `npm run verificar-auditoria`.
async function verificarIntegridad(db) {
  const inicioId = await repositorio.idInicio(db);
  return verificarCadena(await repositorio.todos(db), inicioId);
}

async function consultarIntegridad(pool, usuarioId) {
  await exigirPermiso(pool, usuarioId, "ver_auditoria");
  const { estado, desde, sellados, pendientes, problemas } = await verificarIntegridad(pool);
  return {
    estado,
    desde,
    sellados,
    pendientes,
    total_problemas: problemas.length,
    problemas: problemas.slice(0, PROBLEMAS_VISIBLES),
  };
}

// Sella cada minuto (lo llama index.js al arrancar).
function programarSellado(pool, { cadaMs = CADA_MS, retrasoInicialMs = RETRASO_INICIAL_MS } = {}) {
  let enCurso = false;
  const ejecutar = async () => {
    if (enCurso) return;
    enCurso = true;
    try {
      await sellarPendientes(pool);
    } catch (error) {
      console.error("No se pudo sellar la auditoría:", error.message);
    } finally {
      enCurso = false;
    }
  };
  const inicial = setTimeout(ejecutar, retrasoInicialMs);
  const periodico = setInterval(ejecutar, cadaMs);
  inicial.unref();
  periodico.unref();
  return () => {
    clearTimeout(inicial);
    clearInterval(periodico);
  };
}

module.exports = { sellarPendientes, verificarIntegridad, consultarIntegridad, programarSellado };
