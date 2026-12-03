// Carga de volumen (Fase 0, docs/EVALUACION.md). SOLO LOCAL, base erp_eval.
//
// Uso:  npm run volumen                 (50 proyectos)
//       npm run volumen -- --proyectos 10
//
// Repite por la API el recorrido completo del escenario (cotización → acta de cierre) N veces,
// para que las listas y los tableros tengan volumen antes de medir el rendimiento.

const crypto = require("crypto");
const entorno = require("./evaluacion/entorno");
const { recorrer } = require("./escenario-evaluacion");

async function principal() {
  const i = process.argv.indexOf("--proyectos");
  const cantidad = i > -1 ? Number(process.argv[i + 1]) : 50;
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 500) {
    throw new Error("--proyectos debe ser un entero entre 1 y 500");
  }
  entorno.configurarEntorno();
  await entorno.prepararBase();
  const servidor = await entorno.iniciarServidor();
  // Sin correo configurado, cada aviso escribe un error en consola: aquí se calla.
  const errorOriginal = console.error;
  console.error = (...args) => {
    if (!String(args[0]).startsWith("No se pudo enviar el correo")) errorOriginal(...args);
  };
  const inicio = performance.now();
  try {
    const api = await entorno.crearClienteApi(servidor.base);
    for (let n = 1; n <= cantidad; n += 1) {
      const { codigos } = await recorrer(api, crypto.randomBytes(4).toString("hex"));
      if (n % 10 === 0 || n === cantidad) console.log(`  ${n}/${cantidad} · ${codigos.proyecto}`);
    }
    const segundos = (performance.now() - inicio) / 1000;
    console.log(
      `\n${cantidad} proyectos y ${api.pasos.length} peticiones en ${segundos.toFixed(1)} s (${process.env.DB_NAME}).`
    );
  } finally {
    console.error = errorOriginal;
    await servidor.cerrar();
  }
}

principal().catch((error) => {
  console.error(`La carga falló: ${error.message}`);
  process.exit(1);
});
