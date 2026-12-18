// Comprueba que la auditoría no se cambió por fuera del ERP. SOLO LECTURA (Fase 7e).
//
// Uso:  npm run verificar-auditoria -- local         (variables DB_*)
//       npm run verificar-auditoria -- staging       (~/.erp-auditoria.env, AUDITORIA_STAGING_*)
//       npm run verificar-auditoria -- produccion    (~/.erp-auditoria.env, AUDITORIA_PROD_*)
//
//       --sello <hash>   comprueba además que un sello anotado antes sigue en la cadena. Es lo que
//                        descubre que se borraron los últimos registros o se rehízo la cadena.
//
// Termina con 0 si todo cuadra, 1 si la cadena está rota (o el sello no está) y 2 si el uso es
// incorrecto. Reglas en src/dominio/cadenaAuditoria.js.

const { conectar, ENTORNOS } = require("./desconexiones/lectura");
const { verificarIntegridad } = require("../src/servicios/integridadAuditoria");
const { registroConHash } = require("../src/repositorios/cadenaAuditoriaRepositorio");

const VISIBLES = 20;

function leerArgumentos(argumentos) {
  const [entorno = "local", ...resto] = argumentos;
  if (!ENTORNOS.includes(entorno)) return null;
  if (resto.length === 0) return { entorno, sello: null };
  const valido = resto.length === 2 && resto[0] === "--sello" && /^[0-9a-f]{64}$/i.test(resto[1]);
  return valido ? { entorno, sello: resto[1].toLowerCase() } : null;
}

function imprimir(r, descripcion) {
  console.log(`\nIntegridad de la auditoría — ${descripcion}\n`);
  console.log(`Cadena: ${r.estado === "integra" ? "íntegra" : "ROTA"} (desde ${r.desde || "—"})`);
  console.log(`Registros sellados: ${r.sellados} · por sellar: ${r.pendientes}`);
  if (r.ultimo) console.log(`Último sello: registro ${r.ultimo.registro} · ${r.ultimo.hash}`);
  if (r.problemas.length) {
    console.log(`\nProblemas: ${r.problemas.length}`);
    r.problemas.slice(0, VISIBLES).forEach((p) => console.log(`  - ${p.mensaje}`));
    if (r.problemas.length > VISIBLES) {
      console.log(`  … y ${r.problemas.length - VISIBLES} más`);
    }
  }
}

async function principal() {
  const opciones = leerArgumentos(process.argv.slice(2));
  if (!opciones) {
    console.error(`Uso: npm run verificar-auditoria -- ${ENTORNOS.join("|")} [--sello <hash>]`);
    process.exit(2);
  }
  if (opciones.entorno === "local") require("dotenv").config({ quiet: true });
  const conexion = await conectar(opciones.entorno);
  try {
    const db = { query: async (sql, parametros) => [await conexion.leer(sql, parametros)] };
    const resultado = await verificarIntegridad(db);
    imprimir(resultado, conexion.descripcion);
    let correcto = resultado.estado === "integra";
    if (opciones.sello) {
      const registro = await registroConHash(db, opciones.sello);
      console.log(
        registro
          ? `\nEl sello anotado sigue en la cadena (registro ${registro}).`
          : "\nEl sello anotado NO está en la cadena: se borró o se rehízo."
      );
      correcto = correcto && Boolean(registro);
    }
    process.exitCode = correcto ? 0 : 1;
  } finally {
    await conexion.cerrar();
  }
}

if (require.main === module) {
  principal().catch((error) => {
    console.error(`No se pudo verificar la auditoría: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { leerArgumentos };
