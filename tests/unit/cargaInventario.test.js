const {
  MAX_FILAS,
  numero,
  detectarColumnas,
  leerLibro,
  tipoDeHoja,
} = require("../../src/dominio/cargaInventario");

// Títulos del FO-AM-001 oficial: UBICACIÓN en dos filas (AREA, BLOQUE, ESTANTE Y POSICION).
const OFICIAL = [
  [
    "ITEM",
    "CATEGORIA",
    "CÓDIGO",
    "CANTIDAD INVENTARIO",
    "UdM",
    "DESCRIPCIÓN",
    "MARCA",
    "ESTADO",
    "UBICACIÓN",
    null,
    null,
    "STOCK MÍNIMO",
    ".",
    "NOVEDAD",
    "COSTO UNITARIO (SIN IVA)",
  ],
  [null, null, null, null, null, null, null, null, "AREA", "BLOQUE", "ESTANTE Y POSICION"],
];

// fila: [codigo, cantidad, unidad, descripcion, costo, area, bloque, nivel, minimo]
function filaOficial([codigo, cantidad, unidad, descripcion, costo, area, bloque, nivel, minimo]) {
  return [
    1,
    "Categoría",
    codigo,
    cantidad,
    unidad,
    descripcion,
    "Marca",
    "Nuevo",
    area ?? null,
    bloque ?? null,
    nivel ?? null,
    minimo ?? null,
    1,
    "solicitar material",
    costo ?? null,
  ];
}

const hoja = (nombre, filas) => ({ sheet: nombre, data: [...OFICIAL, ...filas.map(filaOficial)] });
const mensajes = (lista) => lista.map((e) => e.mensaje);

describe("Carga inicial del inventario: lectura del Excel", () => {
  test("el tipo sale del nombre de la hoja, sin importar tildes ni mayúsculas", () => {
    expect(tipoDeHoja("MATERIALES")).toBe("material");
    expect(tipoDeHoja("Herramientas")).toBe("herramienta");
    expect(tipoDeHoja(" gases ")).toBe("gas");
    expect(tipoDeHoja("REGISTRO Entradas - Salidas")).toBeNull();
    expect(tipoDeHoja("CONFIGURACION")).toBeNull();
  });

  test("encuentra las columnas del formato oficial y las de una sola fila de títulos", () => {
    const oficial = detectarColumnas(OFICIAL);
    expect(oficial.inicio).toBe(2);
    expect(oficial.faltan).toEqual([]);
    expect(oficial.columnas).toMatchObject({
      codigo: 2,
      cantidad: 3,
      unidad: 4,
      descripcion: 5,
      area: 8,
      bloque: 9,
      nivel: 10,
      stock_minimo: 11,
      costo: 14,
    });

    const simple = detectarColumnas([
      ["Titulo del formato"],
      ["Código", "Descripción", "Unidad de medida", "Cantidad", "Costo", "Área", "Nivel"],
    ]);
    expect(simple.inicio).toBe(2);
    expect(simple.columnas).toMatchObject({
      codigo: 0,
      descripcion: 1,
      unidad: 2,
      cantidad: 3,
      costo: 4,
      area: 5,
      nivel: 6,
    });

    expect(detectarColumnas([["CÓDIGO", "DESCRIPCIÓN"]]).faltan).toEqual([
      "UdM",
      "CANTIDAD INVENTARIO",
    ]);
    expect(detectarColumnas([["A", "B"]])).toBeNull();
  });

  test("lee las filas, salta las vacías del formato y no lee REGISTRO ni CONFIGURACION", () => {
    const vaciaDelFormato = [
      1,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      50,
      1,
      "solicitar material",
    ];
    const libro = leerLibro([
      {
        sheet: "MATERIALES",
        data: [
          ...OFICIAL,
          filaOficial([
            "VS-12",
            12,
            "und",
            "Válvula solenoide",
            420000,
            "almacen 2 piso",
            "a1",
            "2",
            2,
          ]),
          vaciaDelFormato,
          filaOficial([1001, "3,5", "kg", "Tamiz", "38000.5"]),
        ],
      },
      hoja("GASES", [["O2-6", 10, "cil", "Oxígeno 6 m3", 95000]]),
      {
        sheet: "REGISTRO Entradas - Salidas",
        data: [
          ["FECHA", "CÓDIGO"],
          ["2026-01-01", "X"],
        ],
      },
      { sheet: "CONFIGURACION", data: [["AREA"], ["CASITA"]] },
    ]);

    expect(libro.errores).toEqual([]);
    expect(libro.hojas).toEqual([
      { hoja: "MATERIALES", tipo: "material", filas: 2 },
      { hoja: "GASES", tipo: "gas", filas: 1 },
    ]);
    expect(libro.filas[0]).toMatchObject({
      hoja: "MATERIALES",
      fila: 3,
      tipo: "material",
      codigo: "VS-12",
      cantidad: 12,
      costo: 420000,
      stock_minimo: 2,
      area: "ALMACEN 2 PISO",
      bloque: "BLOQUE A1",
      nivel: "NIVEL 2",
    });
    expect(libro.filas[1]).toMatchObject({
      fila: 5,
      codigo: "1001",
      cantidad: 3.5,
      costo: 38000.5,
    });
    expect(libro.filas[2]).toMatchObject({ tipo: "gas", codigo: "O2-6" });
    expect(libro.resumen).toEqual({
      items: 3,
      por_tipo: { material: 2, equipo: 0, herramienta: 0, gas: 1 },
      con_existencias: 3,
      valor_total: 12 * 420000 + 3.5 * 38000.5 + 10 * 95000,
    });
  });

  test("cada problema de una fila es un error con su hoja, fila y código", () => {
    const largo = "X".repeat(41);
    const libro = leerLibro([
      hoja("MATERIALES", [
        ["", 1, "", ""],
        ["A-1", -2, "und", "Negativo"],
        ["A-2", "muchos", "und", "No es número", "caro"],
        ["A-3", 1, "und", "Ubicación", 10, "BODEGA", "Z9", "NIVEL 9"],
        [largo, 1, "und", "Código largo", 10],
        ["A-5", 1, "und", "Mínimo raro", 10, null, null, null, -1],
      ]),
    ]);
    const de = (fila) => mensajes(libro.errores.filter((e) => e.fila === fila));
    expect(de(3)).toEqual(["Falta el código", "Falta la descripción", "Falta la unidad (UdM)"]);
    expect(de(4)).toEqual(["La cantidad no puede ser negativa"]);
    expect(de(5)).toEqual(["La cantidad no es un número", "El costo unitario no es un número"]);
    expect(de(6)).toEqual([
      'El área "BODEGA" no está en la lista de CONFIGURACION',
      'El bloque "Z9" no está en la lista de CONFIGURACION',
      'El estante y posición "NIVEL 9" no está en la lista de CONFIGURACION',
    ]);
    expect(de(7)).toEqual(["el código pasa de 40 caracteres"]);
    expect(de(8)).toEqual(["El stock mínimo no puede ser negativo"]);
    expect(libro.errores.find((e) => e.fila === 4)).toMatchObject({
      hoja: "MATERIALES",
      codigo: "A-1",
    });
  });

  test("un código repetido es un error, aunque esté en otra hoja o en minúsculas", () => {
    const libro = leerLibro([
      hoja("MATERIALES", [
        ["FIC-1", 1, "und", "Uno", 10],
        ["VS-12", 1, "und", "Con guion", 10],
        ["VS 12", 1, "und", "Con espacio (otro código)", 10],
      ]),
      hoja("EQUIPOS", [["fic-1", 1, "und", "Repetido", 10]]),
    ]);
    expect(libro.errores).toEqual([
      {
        hoja: "EQUIPOS",
        fila: 3,
        codigo: "fic-1",
        mensaje: "El código está repetido (también en MATERIALES, fila 3)",
      },
    ]);
  });

  test("sin cantidad queda en 0 y sin costo entra a $0: son advertencias, no errores", () => {
    const libro = leerLibro([
      hoja("HERRAMIENTA", [
        ["H-1", null, "und", "Sin cantidad", 50000],
        ["H-2", 3, "und", "Sin costo"],
        ["H-3", 0, "und", "En cero y sin costo"],
      ]),
    ]);
    expect(libro.errores).toEqual([]);
    expect(libro.filas.map((f) => [f.codigo, f.cantidad, f.costo])).toEqual([
      ["H-1", 0, 50000],
      ["H-2", 3, 0],
      ["H-3", 0, 0],
    ]);
    expect(libro.advertencias.map((a) => [a.codigo, a.mensaje])).toEqual([
      ["H-1", "Sin cantidad: queda en 0"],
      ["H-2", "Sin costo unitario: entra a $0 y lo que salga a un proyecto no le suma costo"],
    ]);
    expect(libro.resumen.con_existencias).toBe(1);
  });

  test("errores del archivo: sin hojas del formato, sin ítems, sin columnas o demasiados ítems", () => {
    expect(mensajes(leerLibro([{ sheet: "Hoja1", data: [["a"]] }]).errores)).toEqual([
      "El archivo no tiene las hojas del FO-AM-001 (MATERIALES, EQUIPOS, HERRAMIENTA o GASES)",
    ]);
    expect(mensajes(leerLibro([hoja("MATERIALES", [])]).errores)).toEqual([
      "El archivo no trae ítems",
    ]);
    expect(
      leerLibro([{ sheet: "EQUIPOS", data: [["CÓDIGO", "DESCRIPCIÓN", "UdM"]] }]).errores
    ).toEqual([
      {
        hoja: "EQUIPOS",
        fila: null,
        codigo: null,
        mensaje: "Faltan las columnas CANTIDAD INVENTARIO",
      },
    ]);
    const muchas = Array.from({ length: MAX_FILAS + 1 }, (_, i) => [`M-${i}`, 1, "und", "Ítem", 1]);
    expect(mensajes(leerLibro([hoja("MATERIALES", muchas)]).errores)).toEqual([
      `El archivo trae ${MAX_FILAS + 1} ítems; el máximo por carga es ${MAX_FILAS}`,
    ]);
  });

  test("números: punto o coma decimal y signo $; con separador de miles no se adivina", () => {
    expect(numero(12)).toBe(12);
    expect(numero("1.5")).toBe(1.5);
    expect(numero("1,5")).toBe(1.5);
    expect(numero("$ 1200")).toBe(1200);
    expect(numero("")).toBeNull();
    expect(numero(null)).toBeNull();
    expect(numero("1.000,50")).toBeNaN();
    expect(numero("diez")).toBeNaN();
  });
});
