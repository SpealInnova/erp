const {
  resumenCotizacion,
  completarResumen,
  rentabilidadProyecto,
} = require("../../src/dominio/margenCotizacion");
const {
  DOCUMENTOS,
  nivelCotizacion,
  condicionesQueAplican,
  motivosNivel,
  validarNivel,
} = require("../../src/dominio/nivelesAprobacion");
const { requisitosPorCargar, claveRequisito } = require("../../src/dominio/requisitosCotizacion");
const { faltantesCotizacion } = require("../../src/dominio/datosObligatorios");
const { CLAVES } = require("../../src/dominio/permisos");
const { ErrorCompraIncompleta } = require("../../src/dominio/erroresCompras");

// Fase 7d (retroalimentación de Calidad, decisiones del 2026-12-17): costo y margen de la
// cotización, aprobación comercial por nivel, requisitos del cliente y rentabilidad.
describe("margen de la cotización (filas 2.5 y 2.6)", () => {
  const items = [
    {
      cantidad: 2,
      valor_unitario: 1000,
      costo_unitario: 600,
      descuento_porcentaje: 10,
      iva_porcentaje: 19,
    },
    {
      cantidad: 1,
      valor_unitario: 500,
      costo_unitario: 100,
      descuento_porcentaje: 0,
      iva_porcentaje: 0,
    },
  ];

  test("venta neta antes de IVA, costo, margen, descuento máximo y total con IVA", () => {
    // venta = 2 × 1000 × 0,9 + 500 = 2300; costo = 1200 + 100 = 1300
    expect(resumenCotizacion(items)).toEqual({
      venta_neta: 2300,
      costo: 1300,
      margen: 43.48,
      descuento_max: 10,
      total: 2642,
      items_sin_costo: 0,
    });
  });

  test("con un ítem sin costo no hay costo ni margen", () => {
    const r = resumenCotizacion([
      ...items,
      { cantidad: 1, valor_unitario: 100, costo_unitario: "" },
    ]);
    expect(r.items_sin_costo).toBe(1);
    expect(r.costo).toBeNull();
    expect(r.margen).toBeNull();
  });

  test("sin venta el margen no se conoce; un costo mayor da margen negativo", () => {
    expect(
      resumenCotizacion([{ cantidad: 1, valor_unitario: 0, costo_unitario: 5 }]).margen
    ).toBeNull();
    expect(
      resumenCotizacion([{ cantidad: 1, valor_unitario: 100, costo_unitario: 150 }]).margen
    ).toBe(-50);
  });

  test("las sumas del SQL dan el mismo resumen", () => {
    expect(
      completarResumen({
        venta_neta: 2300,
        costo_estimado: 1300,
        total: 2642,
        descuento_max: 10,
        items_sin_costo: 0,
      })
    ).toEqual(resumenCotizacion(items));
  });
});

describe("niveles de aprobación de cotizaciones", () => {
  const niveles = [
    {
      id: 1,
      monto_desde: 0,
      descuento_desde: null,
      margen_hasta: null,
      cargo: "Gerente Comercial",
    },
    {
      id: 2,
      monto_desde: 500000000,
      descuento_desde: 10,
      margen_hasta: 20,
      cargo: "Gerente General",
    },
  ];
  const resumen = (extra) => ({ total: 1000000, descuento_max: 0, margen: 35, ...extra });

  test("sin pasar ningún límite la aprueba el nivel desde $0", () => {
    expect(nivelCotizacion(niveles, resumen()).cargo).toBe("Gerente Comercial");
  });

  test("cualquier condición del nivel alto lo hace aplicar", () => {
    expect(nivelCotizacion(niveles, resumen({ total: 600000000 })).id).toBe(2);
    expect(nivelCotizacion(niveles, resumen({ descuento_max: 15 })).id).toBe(2);
    expect(nivelCotizacion(niveles, resumen({ margen: 12.5 })).id).toBe(2);
    // el límite es estricto: un descuento igual o un margen igual no lo pasan
    expect(nivelCotizacion(niveles, resumen({ descuento_max: 10, margen: 20 })).id).toBe(1);
  });

  test("el margen cuenta solo si se conoce", () => {
    expect(condicionesQueAplican(niveles[1], resumen({ margen: null }))).toEqual([]);
  });

  test("dice por qué le toca a ese nivel", () => {
    const r = resumen({ descuento_max: 15, margen: 12.5 });
    expect(motivosNivel(niveles[1], r)).toEqual([
      "descuento de 15 %, mayor a 10 %",
      "margen de 12,5 %, menor a 20 %",
    ]);
    // el de $0 aplica siempre, sin motivo
    expect(motivosNivel(niveles[0], r)).toEqual([]);
    expect(motivosNivel(niveles[1], resumen({ total: 600000000 }))).toEqual([
      "total con IVA desde $500.000.000,00",
    ]);
  });

  test("los límites son solo de cotizaciones y nunca del nivel desde $0", () => {
    const valido = validarNivel(
      [],
      { monto_desde: 1000, cargo: "gerente general", descuento_desde: 10, margen_hasta: -5 },
      DOCUMENTOS.COTIZACION
    );
    expect(valido).toEqual({
      monto_desde: 1000,
      cargo: "Gerente General",
      descuento_desde: 10,
      margen_hasta: -5,
    });
    expect(() =>
      validarNivel([], { monto_desde: 1000, cargo: "Gerente General", descuento_desde: 10 })
    ).toThrow(ErrorCompraIncompleta);
    expect(() =>
      validarNivel(
        [],
        { monto_desde: 0, cargo: "Gerente Comercial", margen_hasta: 10 },
        DOCUMENTOS.COTIZACION
      )
    ).toThrow(/aplica siempre/);
    expect(() =>
      validarNivel(
        [],
        { monto_desde: 10, cargo: "Gerente General", descuento_desde: 120 },
        DOCUMENTOS.COTIZACION
      )
    ).toThrow(/0 % a 100 %/);
  });

  test("aprobar_cotizacion ya no es un permiso fijo", () => {
    expect(CLAVES).not.toContain("aprobar_cotizacion");
  });
});

describe("costo de los ítems en los datos obligatorios", () => {
  const base = { fechaValidez: "2099-01-01", itemsEnCero: 0, cliente: {} };
  const sinCosto = (estado) =>
    faltantesCotizacion({ ...base, estado, itemsSinCosto: 2 }).filter(
      (f) => f.campo === "costo_unitario"
    );

  test.each(["borrador", "revision", "aprobacion"])("en %s se pide", (estado) => {
    expect(sinCosto(estado)).toEqual([
      expect.objectContaining({ etiqueta: "2 ítems sin costo", de: "cotizacion" }),
    ]);
  });

  test.each(["enviada", "aceptada", "rechazada"])(
    "en %s ya no (las anteriores, D22.a)",
    (estado) => {
      expect(sinCosto(estado)).toEqual([]);
    }
  );
});

describe("requisitos del cliente (fila 3.1)", () => {
  test("carga solo los técnicos que no están, sin repetir", () => {
    const deCotizacion = [
      { tipo: "tecnico", descripcion: "Pureza mínima 93 %" },
      { tipo: "comercial", descripcion: "Pago a 30 días" },
      { tipo: "tecnico", descripcion: "Presión de salida 4 bar" },
      { tipo: "tecnico", descripcion: "  presion de SALIDA 4 bar " },
    ];
    const existentes = [{ requisito: "Pureza mínima 93 %" }];
    expect(requisitosPorCargar(deCotizacion, existentes)).toEqual([
      { requisito: "Presión de salida 4 bar", fuente: "cliente" },
    ]);
    expect(claveRequisito("  Presión  DE salida ")).toBe("presion de salida");
  });
});

describe("rentabilidad del proyecto (fila 7.2)", () => {
  const cotizaciones = [
    {
      estado: "aceptada",
      items: [{ cantidad: 1, valor_unitario: 1000, costo_unitario: 700, descuento_porcentaje: 0 }],
    },
    {
      estado: "enviada",
      items: [{ cantidad: 1, valor_unitario: 9999, costo_unitario: 1, descuento_porcentaje: 0 }],
    },
  ];

  test("venta y presupuesto de costos de las aceptadas; rentabilidad con el costo real", () => {
    expect(rentabilidadProyecto(cotizaciones, 800)).toEqual({
      venta: 1000,
      presupuesto_costos: 700,
      items_sin_costo: 0,
      margen_estimado: 30,
      costo_real: 800,
      rentabilidad_real: 200,
      margen_real: 20,
    });
  });

  test("sin aceptadas no hay rentabilidad", () => {
    expect(rentabilidadProyecto([cotizaciones[1]], 0)).toBeNull();
  });
});
