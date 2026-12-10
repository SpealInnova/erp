// Auditor de desconexiones entre los datos de los proyectos. SOLO LECTURA.
//
// Uso:  npm run auditar -- local         (variables DB_*)
//       npm run auditar -- staging       (~/.erp-auditoria.env, AUDITORIA_STAGING_*)
//       npm run auditar -- produccion    (~/.erp-auditoria.env, AUDITORIA_PROD_*)
//
// Mide las 15 desconexiones de scripts/desconexiones/consultas.js y deja el resultado (solo
// conteos y códigos) en evaluacion-resultados/linea-base-<entorno>-<fecha>.json; en local, el
// nombre lleva también la base. Detalle en docs/EVALUACION.md.

const fs = require("fs");
const path = require("path");
const { conectar, ENTORNOS } = require("./desconexiones/lectura");
const { DESCONEXIONES, contarRegistros } = require("./desconexiones/consultas");

const CARPETA = path.join(__dirname, "..", "evaluacion-resultados");
const EJEMPLOS = 5;

const noSuma = (indicador) => Boolean(indicador.estructural || indicador.informativo);

// Mide todo con una función leer() de solo lectura. La usan el script y las pruebas.
async function auditar(leer) {
  const contexto = {};
  const resultado = [];
  for (const d of DESCONEXIONES) {
    const indicadores = await d.medir(leer, contexto);
    resultado.push({
      clave: d.clave,
      titulo: d.titulo,
      // Ni los estructurales ni los informativos suman (ver docs/EVALUACION.md).
      casos: indicadores.filter((i) => !noSuma(i)).reduce((n, i) => n + i.casos.length, 0),
      // id estable (D1.a, D1.b...) para comparar mediciones entre fases
      indicadores: indicadores.map((i, n) => ({
        id: `${d.clave}.${String.fromCharCode(97 + n)}`,
        ...i,
        cantidad: i.casos.length,
      })),
    });
  }
  return { desconexiones: resultado, registros: await contarRegistros(leer) };
}

function imprimir(medicion, descripcion) {
  console.log(`\nDesconexiones de datos — ${descripcion}\n`);
  medicion.desconexiones.forEach((d) => {
    console.log(`${d.clave.padEnd(4)} ${d.titulo}: ${d.casos} caso(s)`);
    d.indicadores.forEach((i) => {
      const sobre = i.total !== undefined ? ` de ${i.total}` : "";
      const marca = i.estructural ? " [estructural]" : i.informativo ? " [informativo]" : "";
      const ejemplos = [...new Set(i.casos)].slice(0, EJEMPLOS).join(", ");
      console.log(
        `  ${i.id.padEnd(6)} ${i.texto}: ${i.cantidad}${sobre}${marca}${ejemplos ? `  (${ejemplos})` : ""}`
      );
    });
  });
  const total = medicion.desconexiones.reduce((n, d) => n + d.casos, 0);
  console.log(`\nTotal (sin contar estructurales ni informativos): ${total} caso(s)`);
  console.log(
    "Registros vivos: " +
      Object.entries(medicion.registros)
        .map(([t, n]) => `${t} ${n}`)
        .join(" · ")
  );
}

async function principal() {
  const entorno = process.argv[2] || "local";
  if (!ENTORNOS.includes(entorno)) {
    console.error(`Uso: npm run auditar -- ${ENTORNOS.join("|")}`);
    process.exit(2);
  }
  if (entorno === "local") require("dotenv").config({ quiet: true });
  const conexion = await conectar(entorno);
  try {
    const medicion = await auditar(conexion.leer);
    imprimir(medicion, conexion.descripcion);
    fs.mkdirSync(CARPETA, { recursive: true });
    const fecha = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    // En local se distingue la base (erp_demo, erp_eval...).
    const nombre = entorno === "local" ? `local-${process.env.DB_NAME}` : entorno;
    const archivo = path.join(CARPETA, `linea-base-${nombre}-${fecha}.json`);
    fs.writeFileSync(
      archivo,
      JSON.stringify({ entorno, medido_en: new Date().toISOString(), ...medicion }, null, 2)
    );
    console.log(`\nGuardado en ${path.relative(process.cwd(), archivo)}`);
  } finally {
    await conexion.cerrar();
  }
}

if (require.main === module) {
  principal().catch((error) => {
    console.error(`No se pudo auditar: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { auditar };
