// Plantilla de la carga inicial del almacén y un inventario ficticio para probarla.
//
// Uso:  node scripts/plantilla-carga-inventario.js plantilla
//         → src/public/plantillas/carga-inicial-inventario.xlsx (la que se descarga en el ERP)
//       node scripts/plantilla-carga-inventario.js ficticio [ruta.xlsx]
//         → evaluacion-resultados/inventario-ficticio.xlsx (git lo ignora)
//
// La plantilla sigue el FO-AM-001 (hojas MATERIALES, EQUIPOS y HERRAMIENTA, con UBICACIÓN en
// dos filas) y agrega la hoja GASES y la columna COSTO UNITARIO (SIN IVA). La carga lee las
// columnas por su título (src/dominio/cargaInventario.js): el FO-AM-001 oficial también sirve.
//
// El inventario ficticio usa códigos FIC-I… (FIC-IM material, FIC-IE equipo, FIC-IH
// herramienta, FIC-IG gas): el inventario de datos los cuenta como ficticios y
// `npm run datos-ficticios -- … --borrar` los quita mientras solo tengan la carga inicial.
// No se carga en producción.
//
// write-excel-file es una dependencia de desarrollo: este script no corre en el servidor.

const fs = require("fs");
const path = require("path");
// La versión "universal" (sin hilos ni archiver): la de Node carga un módulo ESM que Jest no lee.
const writeExcelFile = require("write-excel-file/universal-single-thread").default;
const { AREAS, BLOQUES, NIVELES } = require("../src/dominio/inventario");

const RAIZ = path.join(__dirname, "..");
const RUTA_PLANTILLA = path.join(
  RAIZ,
  "src",
  "public",
  "plantillas",
  "carga-inicial-inventario.xlsx"
);
const RUTA_FICTICIO = path.join(RAIZ, "evaluacion-resultados", "inventario-ficticio.xlsx");

const HOJAS = [
  { hoja: "MATERIALES", tipo: "material" },
  { hoja: "EQUIPOS", tipo: "equipo" },
  { hoja: "HERRAMIENTA", tipo: "herramienta" },
  { hoja: "GASES", tipo: "gas" },
];

const TITULO = {
  fontWeight: "bold",
  backgroundColor: "#d9e2f3",
  align: "center",
  alignVertical: "center",
  wrap: true,
};
const ANCHOS = [6, 16, 14, 12, 8, 42, 16, 12, 16, 12, 14, 10, 14];

// Dos filas de títulos, como el FO-AM-001: UBICACIÓN abarca AREA, BLOQUE y ESTANTE Y POSICION.
function titulos() {
  const alto = (value) => ({ ...TITULO, value, rowSpan: 2 });
  return [
    [
      alto("ITEM"),
      alto("CATEGORIA"),
      alto("CÓDIGO"),
      alto("CANTIDAD INVENTARIO"),
      alto("UdM"),
      alto("DESCRIPCIÓN"),
      alto("MARCA"),
      alto("ESTADO"),
      { ...TITULO, value: "UBICACIÓN", columnSpan: 3 },
      null,
      null,
      alto("STOCK MÍNIMO"),
      alto("COSTO UNITARIO (SIN IVA)"),
    ],
    [
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      { ...TITULO, value: "AREA" },
      { ...TITULO, value: "BLOQUE" },
      { ...TITULO, value: "ESTANTE Y POSICION" },
      null,
      null,
    ],
  ];
}

// filas: [{ categoria, codigo, cantidad, unidad, descripcion, marca, estado, area, bloque,
//           nivel, stock_minimo, costo }]
function filaDeDatos(fila, indice) {
  const celda = (valor, tipo = String) =>
    valor === null || valor === undefined || valor === "" ? null : { value: valor, type: tipo };
  return [
    celda(indice + 1, Number),
    celda(fila.categoria),
    celda(fila.codigo),
    celda(fila.cantidad, Number),
    celda(fila.unidad),
    celda(fila.descripcion),
    celda(fila.marca),
    celda(fila.estado),
    celda(fila.area),
    celda(fila.bloque),
    celda(fila.nivel),
    celda(fila.stock_minimo, Number),
    celda(fila.costo, Number),
  ];
}

const INSTRUCCIONES = [
  "Carga inicial del almacén (FO-AM-001)",
  "",
  "1. Llena una fila por ítem en la hoja de su tipo: MATERIALES, EQUIPOS, HERRAMIENTA o GASES.",
  "2. Obligatorios: CÓDIGO (único en todo el almacén), DESCRIPCIÓN, UdM y CANTIDAD INVENTARIO (0 si no hay).",
  "3. COSTO UNITARIO (SIN IVA): el costo de cada unidad. Sin costo, lo que entra queda a $0.",
  "4. UBICACIÓN: AREA, BLOQUE y ESTANTE Y POSICION deben ser de la hoja CONFIGURACION (o vacíos).",
  "5. En el ERP: Almacén → Inventario → Carga inicial. Primero se revisa el archivo; si hay un",
  "   solo error no se carga nada. Corrige y vuelve a subirlo.",
  '6. Cada ítem con cantidad queda con una entrada en el kardex: "Carga inicial".',
  "",
  "También sirve el FO-AM-001 oficial: la carga busca las columnas por su título.",
];

function construirLibro(filasPorTipo = {}) {
  const hojas = HOJAS.map(({ hoja, tipo }) => ({
    sheet: hoja,
    data: [...titulos(), ...(filasPorTipo[tipo] || []).map(filaDeDatos)],
    columns: ANCHOS.map((width) => ({ width })),
    stickyRowsCount: 2,
  }));
  const configuracion = [
    ["AREA", "BLOQUE", "ESTANTE Y POSICION"].map((value) => ({ ...TITULO, value })),
    ...Array.from({ length: Math.max(AREAS.length, BLOQUES.length, NIVELES.length) }, (_, i) =>
      [AREAS[i], BLOQUES[i], NIVELES[i]].map((value) => (value ? { value } : null))
    ),
  ];
  return [
    {
      sheet: "INSTRUCCIONES",
      data: INSTRUCCIONES.map((value) => [{ value }]),
      columns: [{ width: 110 }],
    },
    ...hojas,
    {
      sheet: "CONFIGURACION",
      data: configuracion,
      columns: [{ width: 18 }, { width: 14 }, { width: 20 }],
    },
  ];
}

async function aBuffer(filasPorTipo) {
  return Buffer.from(await writeExcelFile(construirLibro(filasPorTipo)).toArrayBuffer());
}

// ----------------------------------------------------------------- inventario ficticio

const A2 = "ALMACEN 2 PISO";
const A1 = "ALMACEN 1 PISO";
const PSA = "PSA MEZZANINE";
const OF = "PSA OFICINA";
const CA = "CASITA";

// [categoria, descripcion, marca, unidad, cantidad, costo, minimo, area, bloque, nivel]
// prettier-ignore
const FICTICIOS = {
  material: ["IM", [
    ["Racores", 'Racor recto 1/4" NPT x tubo 8 mm', "Legris", "und", 120, 6800, 30, A2, "BLOQUE A1", "NIVEL 1"],
    ["Racores", 'Racor codo 1/2" NPT x tubo 12 mm', "Legris", "und", 60, 11200, 20, A2, "BLOQUE A1", "NIVEL 2"],
    ["Racores", 'Te igual 1/2" inox 316', "Swagelok", "und", 18, 86000, 6, A2, "BLOQUE A1", "NIVEL 3"],
    ["Racores", 'Unión doble 3/4" inox', "Swagelok", "und", 4, 132000, 6, A2, "BLOQUE A1", "NIVEL 4"],
    ["Tubería", "Tubo de cobre tipo L 1/2\" (tramo 6 m)", "Nacobre", "tramo", 25, 168000, 8, A1, "BLOQUE D1", "NIVEL 1"],
    ["Tubería", "Tubo de cobre tipo L 3/4\" (tramo 6 m)", "Nacobre", "tramo", 10, 246000, 4, A1, "BLOQUE D1", "NIVEL 2"],
    ["Tubería", "Manguera de poliuretano 8 mm", "Festo", "m", 200, 4200, 50, A2, "BLOQUE A2", "NIVEL 1"],
    ["Tubería", "Manguera de poliuretano 12 mm", "Festo", "m", 35, 7800, 40, A2, "BLOQUE A2", "NIVEL 2"],
    ["Soldadura", "Varilla de plata 15% (barra)", "Harris", "und", 80, 9500, 20, A2, "BLOQUE A3", "NIVEL 1"],
    ["Soldadura", "Fundente para soldadura de plata 250 g", "Harris", "und", 6, 38000, 2, A2, "BLOQUE A3", "NIVEL 2"],
    ["Eléctricos", "Cable encauchetado 3x14 AWG", "Centelsa", "m", 150, 5600, 50, A2, "BLOQUE B1", "NIVEL 1"],
    ["Eléctricos", "Cable de control 4x18 AWG apantallado", "Centelsa", "m", 90, 7400, 30, A2, "BLOQUE B1", "NIVEL 2"],
    ["Eléctricos", "Relé 24 VDC con base", "Finder", "und", 14, 48000, 4, A2, "BLOQUE B2", "NIVEL 1"],
    ["Eléctricos", "Breaker riel DIN 2x10 A", "Schneider", "und", 9, 52000, 3, A2, "BLOQUE B2", "NIVEL 2"],
    ["Eléctricos", "Fuente 24 VDC 5 A riel DIN", "Mean Well", "und", 3, 186000, 2, A2, "BLOQUE B2", "NIVEL 3"],
    ["Eléctricos", "Bornera de paso 2,5 mm²", "Phoenix Contact", "und", 300, 2100, 100, A2, "BLOQUE B3", "NIVEL 1"],
    ["Control", "PLC compacto 14 E/S 24 VDC", "Siemens", "und", 2, 1450000, 1, OF, "BLOQUE E1", "NIVEL 1"],
    ["Control", "Pantalla HMI 7\"", "Siemens", "und", 1, 2380000, 1, OF, "BLOQUE E1", "NIVEL 2"],
    ["Filtración", "Elemento filtrante 0,01 µm (repuesto)", "Parker", "und", 12, 215000, 4, PSA, "BLOQUE C1", "NIVEL 1"],
    ["Filtración", "Elemento filtrante de carbón activado", "Parker", "und", 5, 248000, 4, PSA, "BLOQUE C1", "NIVEL 2"],
    ["Sellos", "Kit de empaques para válvula angular 1\"", "Bürkert", "kit", 7, 96000, 3, PSA, "BLOQUE C2", "NIVEL 1"],
    ["Sellos", "O-ring Viton 2-214", "Parker", "und", 250, 1800, 50, PSA, "BLOQUE C2", "NIVEL 2"],
    ["Sellos", "Cinta de teflón 3/4\" para oxígeno", "Unasco", "und", 40, 5200, 10, A2, "BLOQUE A4", "NIVEL 1"],
    ["Pintura", "Pintura epóxica verde (galón)", "Pintuco", "gal", 3, 145000, 2, CA, "", ""],
    ["Pintura", "Anticorrosivo gris (galón)", "Pintuco", "gal", 0, null, 1, CA, "", ""],
    ["Tornillería", "Tornillo inox M6 x 20 (caja x 100)", "", "caja", 8, 42000, 2, A2, "BLOQUE A4", "NIVEL 2"],
    ["Tornillería", "Tuerca inox M6 (caja x 100)", "", "caja", 6, 21000, 2, A2, "BLOQUE A4", "NIVEL 3"],
    ["Tornillería", "Chazo expansivo 3/8\"", "Fischer", "und", 0, null, 20, A2, "BLOQUE A4", "NIVEL 4"],
    ["Rotulación", "Etiqueta adhesiva de seguridad O2", "", "und", 500, null, null, OF, "", ""],
    ["Rotulación", "Placa de identificación de equipo (aluminio)", "", "und", 45, 12500, 10, OF, "BLOQUE E2", "NIVEL 1"],
  ]],
  equipo: ["IE", [
    ["Compresores", "Compresor de tornillo 15 HP 8 bar", "Atlas Copco", "und", 1, 38500000, null, PSA, "", ""],
    ["Compresores", "Compresor de pistón 5 HP libre de aceite", "Ingersoll Rand", "und", 0, null, null, PSA, "", ""],
    ["Secado", "Secador refrigerativo 100 cfm", "Parker", "und", 2, 9800000, 1, PSA, "", ""],
    ["Secado", "Secador desecante 50 cfm", "Parker", "und", 1, 14200000, null, PSA, "", ""],
    ["Almacenamiento", "Tanque pulmón 500 L 10 bar", "Metalúrgica Andina", "und", 2, 4600000, null, CA, "", ""],
    ["Almacenamiento", "Tanque de producto 1000 L 10 bar", "Metalúrgica Andina", "und", 1, 7900000, null, CA, "", ""],
    ["Analizadores", "Analizador de oxígeno paramagnético de panel", "SPEAL", "und", 3, 6800000, 2, OF, "BLOQUE E3", "NIVEL 1"],
    ["Analizadores", "Analizador de oxígeno portátil", "SPEAL", "und", 1, 3200000, 1, OF, "BLOQUE E3", "NIVEL 2"],
    ["Analizadores", "Sensor de punto de rocío 4-20 mA", "Vaisala", "und", 2, 5400000, 1, OF, "BLOQUE E3", "NIVEL 3"],
    ["Medición", "Flujómetro másico para oxígeno 0-50 Nm³/h", "Bronkhorst", "und", 1, 8900000, null, OF, "BLOQUE E4", "NIVEL 1"],
    ["Medición", "Transmisor de presión 0-16 bar 4-20 mA", "WIKA", "und", 6, 980000, 2, A2, "BLOQUE C3", "NIVEL 1"],
    ["Gases medicinales", "Central de alarmas de gases medicinales 4 gases", "Amico", "und", 2, 7600000, 1, OF, "BLOQUE E4", "NIVEL 2"],
    ["Gases medicinales", "Manifold automático 2x5 cilindros", "Amico", "und", 1, 12800000, null, CA, "", ""],
    ["Gases medicinales", "Caja de válvulas de zona 3 gases", "Amico", "und", 4, 2900000, 2, A1, "BLOQUE D2", "NIVEL 1"],
    ["Gases medicinales", "Toma de oxígeno tipo DISS", "Amico", "und", 30, 186000, 10, A1, "BLOQUE D2", "NIVEL 2"],
  ]],
  herramienta: ["IH", [
    ["Medición", "Multímetro digital True RMS", "Fluke", "und", 3, 1250000, 1, OF, "BLOQUE E5", "NIVEL 1"],
    ["Medición", "Pinza amperimétrica 600 A", "Fluke", "und", 2, 980000, 1, OF, "BLOQUE E5", "NIVEL 2"],
    ["Medición", "Detector de fugas ultrasónico", "UE Systems", "und", 1, 4300000, null, OF, "BLOQUE E5", "NIVEL 3"],
    ["Medición", "Manómetro patrón 0-25 bar clase 0,25", "WIKA", "und", 1, 2100000, null, OF, "BLOQUE E5", "NIVEL 4"],
    ["Ajuste", "Torquímetro 10-60 N·m", "Gedore", "und", 2, 690000, 1, A2, "BLOQUE C4", "NIVEL 1"],
    ["Ajuste", "Juego de llaves mixtas 8-24 mm", "Stanley", "juego", 4, 320000, 2, A2, "BLOQUE C4", "NIVEL 2"],
    ["Ajuste", "Llave para tubo 14\"", "Ridgid", "und", 3, 215000, 1, A2, "BLOQUE C4", "NIVEL 3"],
    ["Corte", "Cortatubos para cobre 1/8\"-1 1/8\"", "Ridgid", "und", 5, 168000, 2, A2, "BLOQUE D3", "NIVEL 1"],
    ["Corte", "Escariador de tubo", "Ridgid", "und", 4, 54000, 2, A2, "BLOQUE D3", "NIVEL 2"],
    ["Conformado", "Abocinador de cobre con excéntrica", "Ridgid", "und", 2, 410000, 1, A2, "BLOQUE D3", "NIVEL 3"],
    ["Soldadura", "Equipo de oxicorte portátil", "Harris", "und", 1, 2600000, null, CA, "", ""],
    ["Soldadura", "Antorcha para soldadura de plata", "Harris", "und", 3, 380000, 1, A2, "BLOQUE D4", "NIVEL 1"],
    ["Eléctricas", "Taladro percutor 1/2\" 850 W", "DeWalt", "und", 2, 540000, 1, A2, "BLOQUE D4", "NIVEL 2"],
    ["Eléctricas", "Pulidora 4 1/2\"", "DeWalt", "und", 1, 390000, 1, A2, "BLOQUE D4", "NIVEL 3"],
    ["Seguridad", "Arnés de cuerpo completo", "3M", "und", 0, null, 2, A1, "BLOQUE D4", "NIVEL 4"],
  ]],
  gas: ["IG", [
    ["Oxígeno", "Oxígeno medicinal cilindro 6,5 m³", "", "cil", 24, 95000, 10, CA, "", ""],
    ["Oxígeno", "Oxígeno medicinal cilindro 1 m³ (portátil)", "", "cil", 15, 48000, 8, CA, "", ""],
    ["Oxígeno", "Oxígeno industrial cilindro 6 m³", "", "cil", 9, 72000, 10, CA, "", ""],
    ["Nitrógeno", "Nitrógeno industrial cilindro 6 m³", "", "cil", 12, 68000, 5, CA, "", ""],
    ["Aire", "Aire medicinal cilindro 6 m³", "", "cil", 6, 82000, 4, CA, "", ""],
    ["Dióxido de carbono", "CO2 industrial cilindro 25 kg", "", "cil", 4, 165000, 2, CA, "", ""],
    ["Argón", "Argón cilindro 6 m³", "", "cil", 3, 210000, 2, CA, "", ""],
    ["Mezclas", "Mezcla argón/CO2 80/20 cilindro 6 m³", "", "cil", 2, 235000, 2, CA, "", ""],
    ["Calibración", "Gas patrón 21% O2 en N2 (cilindro 34 L)", "", "cil", 5, 420000, 2, OF, "BLOQUE E2", "NIVEL 2"],
    ["Calibración", "Gas cero N2 99,999% (cilindro 34 L)", "", "cil", 3, 390000, 2, OF, "BLOQUE E2", "NIVEL 3"],
  ]],
};

function inventarioFicticio() {
  return Object.fromEntries(
    Object.entries(FICTICIOS).map(([tipo, [sigla, filas]]) => [
      tipo,
      filas.map(
        (
          [categoria, descripcion, marca, unidad, cantidad, costo, minimo, area, bloque, nivel],
          i
        ) => ({
          categoria,
          codigo: `FIC-${sigla}-${String(i + 1).padStart(3, "0")}`,
          cantidad,
          unidad,
          descripcion,
          marca,
          estado: "Nuevo",
          area,
          bloque,
          nivel,
          stock_minimo: minimo,
          costo,
        })
      ),
    ])
  );
}

async function escribir(ruta, filasPorTipo) {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, await aBuffer(filasPorTipo));
  console.log(`Escrito: ${path.relative(RAIZ, ruta)}`);
}

async function main() {
  const [modo, ruta] = process.argv.slice(2);
  if (modo === "plantilla") return escribir(RUTA_PLANTILLA, {});
  if (modo === "ficticio") {
    const filas = inventarioFicticio();
    const total = Object.values(filas).reduce((n, lista) => n + lista.length, 0);
    await escribir(ruta ? path.resolve(ruta) : RUTA_FICTICIO, filas);
    console.log(`${total} ítems ficticios (códigos FIC-I…). Solo para local y staging.`);
    return undefined;
  }
  console.log("Uso: node scripts/plantilla-carga-inventario.js plantilla | ficticio [ruta.xlsx]");
  process.exitCode = 1;
  return undefined;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { construirLibro, aBuffer, inventarioFicticio };
