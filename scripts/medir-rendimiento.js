// Rendimiento de listas y tableros (Fase 0, docs/EVALUACION.md). SOLO LOCAL, base erp_eval.
//
// Uso:  npm run rendimiento                  (20 peticiones por ruta)
//       npm run rendimiento -- --veces 50
//
// Pide cada lista y tablero N veces, en serie, y reporta p50, p95 y máximo en milisegundos.
// Primero conviene cargar volumen (npm run volumen).

const fs = require("fs");
const path = require("path");
const entorno = require("./evaluacion/entorno");

const RUTAS = [
  "/proyectos",
  "/clientes",
  "/cotizaciones",
  "/expedientes-diseno",
  "/requisiciones",
  "/ordenes-compra",
  "/equipos",
  "/actas-entrega-equipos",
  "/reportes-servicio-tecnico",
  "/actividades/pendientes",
  "/inventario/items",
  "/inventario/movimientos",
  "/inventario/prestamos",
  "/inventario/por-recibir",
  "/inventario/por-entregar",
  "/tableros/general",
  "/tableros/gerencial",
  "/tableros/tiempos",
  "/tableros/comercial",
  "/tableros/compras",
  "/tableros/diseno",
  "/tableros/soporte",
  "/tableros/entregas",
];

// Rutas con id (Fase 2c): la BOM de un expediente liberado y la de su proyecto. Desde la 3a,
// también la ficha del expediente (trae los proyectos que usan el modelo y sus equipos) y los
// modelos del proyecto. Se reportan con :id para comparar entre mediciones.
async function rutasConId(api) {
  const { expedientes } = (await api.get("/expedientes-diseno?estado=aprobado&tamanoPagina=1"))
    .datos;
  if (!expedientes.length) return [];
  const [e] = expedientes;
  return [
    ["/expedientes-diseno/:id/bom", `/expedientes-diseno/${e.id}/bom`],
    ["/proyectos/:id/bom", `/proyectos/${e.proyecto_id}/bom`],
    ["/expedientes-diseno/:id", `/expedientes-diseno/${e.id}`],
    ["/proyectos/:id/modelos", `/proyectos/${e.proyecto_id}/modelos`],
  ];
}

const percentil = (ordenados, p) =>
  ordenados[Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1)];

async function principal() {
  const i = process.argv.indexOf("--veces");
  const veces = i > -1 ? Number(process.argv[i + 1]) : 20;
  if (!Number.isInteger(veces) || veces < 1) throw new Error("--veces debe ser un entero positivo");
  entorno.configurarEntorno();
  await entorno.prepararBase();
  const servidor = await entorno.iniciarServidor();
  const resultados = [];
  try {
    const api = await entorno.crearClienteApi(servidor.base);
    const { total: proyectos } = (await api.get("/proyectos?tamanoPagina=1")).datos;
    const rutas = [...RUTAS.map((r) => [r, r]), ...(await rutasConId(api))];
    for (const [etiqueta, ruta] of rutas) {
      await api.get(ruta); // calentamiento
      const tiempos = [];
      for (let n = 0; n < veces; n += 1) tiempos.push((await api.get(ruta)).ms);
      tiempos.sort((a, b) => a - b);
      resultados.push({
        ruta: etiqueta,
        p50: Math.round(percentil(tiempos, 50)),
        p95: Math.round(percentil(tiempos, 95)),
        max: Math.round(tiempos[tiempos.length - 1]),
      });
    }
    console.log(
      `\nRendimiento — ${veces} peticiones por ruta · ${process.env.DB_NAME}` +
        (proyectos !== undefined ? ` · ${proyectos} proyectos` : "") +
        "\n"
    );
    console.log(
      `  ${"Ruta".padEnd(30)} ${"p50".padStart(6)} ${"p95".padStart(6)} ${"máx".padStart(6)}`
    );
    resultados.forEach((r) =>
      console.log(
        `  ${r.ruta.padEnd(30)} ${String(r.p50).padStart(6)} ${String(r.p95).padStart(6)} ${String(r.max).padStart(6)}`
      )
    );
    fs.mkdirSync(entorno.CARPETA, { recursive: true });
    const archivo = path.join(
      entorno.CARPETA,
      `rendimiento-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`
    );
    fs.writeFileSync(
      archivo,
      JSON.stringify({ medido_en: new Date().toISOString(), veces, proyectos, resultados }, null, 2)
    );
    console.log(`\nGuardado en ${path.relative(process.cwd(), archivo)}`);
  } finally {
    await servidor.cerrar();
  }
}

principal().catch((error) => {
  console.error(`La medición falló: ${error.message}`);
  process.exit(1);
});
