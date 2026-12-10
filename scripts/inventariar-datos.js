// Inventario de los datos de una base. SOLO LECTURA (Fase 5).
//
// Uso:  npm run inventariar -- local         (variables DB_*)
//       npm run inventariar -- staging       (~/.erp-auditoria.env, AUDITORIA_STAGING_*)
//       npm run inventariar -- produccion    (~/.erp-auditoria.env, AUDITORIA_PROD_*)
//
// Clasifica cada registro vivo de las tablas de negocio en:
// - ficticio: lo cargó `npm run datos-ficticios` ("[Ficticio]" o código FIC-), él o lo que lo
//   contiene (el cliente, el proyecto, la requisición);
// - prueba: su nombre, o el de lo que lo contiene, dice prueba, test, demo, QA, E2E, EVAL o
//   ficticio/ficticia sin corchetes (el escenario de evaluación);
// - posible_real: lo demás. El usuario decide registro por registro qué pasa a producción y qué
//   se limpia; este script no copia ni borra nada.
// Imprime el resumen y deja el detalle en evaluacion-resultados/inventario-<entorno>-<fecha>.json:
// código, nombre, quién lo creó (o su responsable) y cuándo. Sin correos, teléfonos ni números de
// identificación: se leen para clasificar y no se guardan.

const fs = require("fs");
const path = require("path");
const { conectar, ENTORNOS } = require("./desconexiones/lectura");

const CARPETA = path.join(__dirname, "..", "evaluacion-resultados");
const CLASES = ["ficticio", "prueba", "posible_real"];
const EJEMPLOS = 5;

const CREADOR = "LEFT JOIN usuarios cr ON cr.id = t.created_by";
const CLIENTE = "LEFT JOIN clientes c ON c.id = t.cliente_id";
const PROYECTO = "LEFT JOIN proyectos p ON p.id = t.proyecto_id";
const CLIENTE_DEL_PROYECTO = "LEFT JOIN clientes c ON c.id = p.cliente_id";
const VIVOS = "WHERE t.deleted_at IS NULL ORDER BY t.id";

// Cada consulta da: id, codigo, nombre, detalle, persona, creado_en y marcas. "marcas" es el
// texto de lo que contiene al registro (y datos que no se guardan); solo sirve para clasificar.
const TABLAS = [
  {
    tabla: "clientes",
    persona: "creó",
    sql: `SELECT t.id, NULL AS codigo, t.nombre_razon_social AS nombre, t.ciudad AS detalle,
            cr.nombre AS persona, t.created_at AS creado_en, t.numero_identificacion AS marcas
          FROM clientes t ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "cotizaciones",
    persona: "creó",
    sql: `SELECT t.id, t.numero_cotizacion AS codigo, c.nombre_razon_social AS nombre,
            t.estado AS detalle, cr.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', c.numero_identificacion, p.nombre_proyecto) AS marcas
          FROM cotizaciones t ${CLIENTE} ${PROYECTO} ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "proyectos",
    persona: "responsable",
    sql: `SELECT t.id, t.codigo_pry AS codigo, t.nombre_proyecto AS nombre, t.estado AS detalle,
            r.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', c.nombre_razon_social, c.numero_identificacion) AS marcas
          FROM proyectos t ${CLIENTE} LEFT JOIN usuarios r ON r.id = t.responsable_id ${VIVOS}`,
  },
  {
    tabla: "expedientes_diseno",
    persona: "creó",
    sql: `SELECT t.id, t.codigo_expediente AS codigo,
            CONCAT_WS(' · ', t.producto_nombre, t.modelo) AS nombre,
            t.estado_liberacion AS detalle, cr.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', p.nombre_proyecto, c.nombre_razon_social, c.numero_identificacion) AS marcas
          FROM expedientes_diseno t ${PROYECTO} ${CLIENTE_DEL_PROYECTO} ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "requisiciones",
    persona: "solicitante",
    sql: `SELECT t.id, t.numero_requisicion AS codigo,
            COALESCE(p.nombre_proyecto, 'Reposición de almacén') AS nombre, t.estado AS detalle,
            s.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', c.nombre_razon_social, c.numero_identificacion,
              (SELECT GROUP_CONCAT(i.codigo SEPARATOR ' ')
                 FROM requisicion_items ri JOIN inventario_items i ON i.id = ri.inventario_item_id
                WHERE ri.requisicion_id = t.id)) AS marcas
          FROM requisiciones t ${PROYECTO} ${CLIENTE_DEL_PROYECTO}
          LEFT JOIN usuarios s ON s.id = t.solicitante_id ${VIVOS}`,
  },
  {
    tabla: "ordenes_compra",
    persona: "creó",
    sql: `SELECT t.id, t.numero_oc AS codigo, pv.razon_social AS nombre, t.estado AS detalle,
            cr.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', pv.nit_cc, rq.numero_requisicion, p.nombre_proyecto,
              c.nombre_razon_social, c.numero_identificacion) AS marcas
          FROM ordenes_compra t
          LEFT JOIN proveedores pv ON pv.id = t.proveedor_id
          LEFT JOIN requisiciones rq ON rq.id = t.requisicion_id
          LEFT JOIN proyectos p ON p.id = rq.proyecto_id ${CLIENTE_DEL_PROYECTO}
          ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "proveedores",
    persona: "creó",
    sql: `SELECT t.id, NULL AS codigo, t.razon_social AS nombre, t.clasificacion AS detalle,
            cr.nombre AS persona, t.created_at AS creado_en, t.nit_cc AS marcas
          FROM proveedores t ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "equipos",
    persona: "creó",
    sql: `SELECT t.id, t.numero_serie AS codigo, CONCAT_WS(' · ', t.descripcion, t.modelo) AS nombre,
            p.codigo_pry AS detalle, cr.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', p.nombre_proyecto, c.nombre_razon_social, c.numero_identificacion) AS marcas
          FROM equipos t ${PROYECTO} ${CLIENTE} ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "actas_entrega_equipos",
    persona: "creó",
    sql: `SELECT t.id, t.numero_acta AS codigo,
            CONCAT_WS(' · ', c.nombre_razon_social, p.nombre_proyecto) AS nombre,
            p.codigo_pry AS detalle, cr.nombre AS persona, t.created_at AS creado_en,
            c.numero_identificacion AS marcas
          FROM actas_entrega_equipos t ${CLIENTE} ${PROYECTO} ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "actas_cierre_satisfaccion",
    persona: "creó",
    sql: `SELECT t.id, t.numero_acta AS codigo,
            CONCAT_WS(' · ', c.nombre_razon_social, p.nombre_proyecto) AS nombre,
            p.codigo_pry AS detalle, cr.nombre AS persona, t.created_at AS creado_en,
            c.numero_identificacion AS marcas
          FROM actas_cierre_satisfaccion t ${CLIENTE} ${PROYECTO} ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "reportes_servicio_tecnico",
    persona: "creó",
    sql: `SELECT t.id, t.numero_reporte AS codigo,
            CONCAT_WS(' · ', c.nombre_razon_social, t.equipo_numero_serie) AS nombre,
            t.tipo_servicio AS detalle, cr.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', c.numero_identificacion, p.nombre_proyecto) AS marcas
          FROM reportes_servicio_tecnico t ${CLIENTE} ${PROYECTO} ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "tareas",
    persona: "creó",
    sql: `SELECT t.id, NULL AS codigo, t.titulo AS nombre, t.estado AS detalle,
            cr.nombre AS persona, t.created_at AS creado_en,
            CONCAT_WS(' ', p.nombre_proyecto, c.nombre_razon_social, c.numero_identificacion) AS marcas
          FROM tareas t ${PROYECTO} ${CLIENTE} ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "inventario_items",
    persona: "creó",
    sql: `SELECT t.id, t.codigo, t.descripcion AS nombre, t.tipo AS detalle,
            cr.nombre AS persona, t.created_at AS creado_en, t.novedad AS marcas
          FROM inventario_items t ${CREADOR} ${VIVOS}`,
  },
  {
    tabla: "usuarios",
    persona: null,
    sql: `SELECT t.id, NULL AS codigo, t.nombre,
            CONCAT_WS(' · ', t.rol, t.cargo, IF(t.activo = 1, 'activo', 'inactivo')) AS detalle,
            NULL AS persona, t.created_at AS creado_en, t.correo AS marcas
          FROM usuarios t ${VIVOS}`,
  },
];

const sinTildes = (texto) => String(texto).normalize("NFD").replace(/[̀-ͯ]/g, "");

// Regla única de la clasificación (la prueban las pruebas unitarias). "Ficticio" gana: un cliente
// "[Ficticio] Hospital de pruebas" es ficticio, no de prueba.
function clasificar({ codigo, nombre, marcas }) {
  const texto = sinTildes([codigo, nombre, marcas].filter(Boolean).join(" "));
  if (/\[ficticio\]/i.test(texto) || /(^|[\s@])FIC-/i.test(texto)) return "ficticio";
  if (/\b(pruebas?|test|tests|demo|qa|e2e|eval|fictici[oa]s?)\b/i.test(texto)) return "prueba";
  return "posible_real";
}

const fecha = (valor) =>
  valor instanceof Date
    ? valor.toISOString().slice(0, 10)
    : valor
      ? String(valor).slice(0, 10)
      : null;

// Lee todo con una función leer() de solo lectura. La usan el script y las pruebas.
async function inventariar(leer) {
  const tablas = [];
  for (const t of TABLAS) {
    const filas = await leer(t.sql);
    // "marcas" no sale del script: puede traer correos o números de identificación.
    const registros = filas.map((f) => ({
      id: f.id,
      codigo: f.codigo ?? `#${f.id}`,
      nombre: f.nombre ?? null,
      detalle: f.detalle ?? null,
      persona: f.persona ?? null,
      creado_en: fecha(f.creado_en),
      clase: clasificar(f),
    }));
    const resumen = Object.fromEntries(
      CLASES.map((clase) => [clase, registros.filter((r) => r.clase === clase).length])
    );
    tablas.push({
      tabla: t.tabla,
      persona: t.persona,
      total: registros.length,
      resumen,
      registros,
    });
  }
  return { tablas };
}

function imprimir(inventario, descripcion) {
  console.log(`\nInventario de datos — ${descripcion}\n`);
  console.log(
    `${"Tabla".padEnd(28)}${"Total".padStart(7)}${"Ficticio".padStart(10)}${"Prueba".padStart(8)}${"Posible real".padStart(14)}`
  );
  inventario.tablas.forEach((t) => {
    console.log(
      `${t.tabla.padEnd(28)}${String(t.total).padStart(7)}${String(t.resumen.ficticio).padStart(10)}` +
        `${String(t.resumen.prueba).padStart(8)}${String(t.resumen.posible_real).padStart(14)}`
    );
  });
  console.log("\nPosibles reales (primeros de cada tabla):");
  inventario.tablas.forEach((t) => {
    const reales = t.registros.filter((r) => r.clase === "posible_real");
    if (!reales.length) return;
    const ejemplos = reales
      .slice(0, EJEMPLOS)
      .map((r) => `${r.codigo}${r.nombre ? ` ${r.nombre}` : ""}`)
      .join(" | ");
    const mas = reales.length > EJEMPLOS ? ` (y ${reales.length - EJEMPLOS} más)` : "";
    console.log(`  ${t.tabla}: ${ejemplos}${mas}`);
  });
}

async function principal() {
  const entorno = process.argv[2] || "local";
  if (!ENTORNOS.includes(entorno)) {
    console.error(`Uso: npm run inventariar -- ${ENTORNOS.join("|")}`);
    process.exit(2);
  }
  if (entorno === "local") require("dotenv").config({ quiet: true });
  const conexion = await conectar(entorno);
  try {
    const inventario = await inventariar(conexion.leer);
    imprimir(inventario, conexion.descripcion);
    fs.mkdirSync(CARPETA, { recursive: true });
    const marca = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const nombre = entorno === "local" ? `local-${process.env.DB_NAME}` : entorno;
    const archivo = path.join(CARPETA, `inventario-${nombre}-${marca}.json`);
    fs.writeFileSync(
      archivo,
      JSON.stringify({ entorno, medido_en: new Date().toISOString(), ...inventario }, null, 2)
    );
    console.log(`\nDetalle en ${path.relative(process.cwd(), archivo)}`);
  } finally {
    await conexion.cerrar();
  }
}

if (require.main === module) {
  principal().catch((error) => {
    console.error(`No se pudo inventariar: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { inventariar, clasificar, TABLAS };
