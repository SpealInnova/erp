const {
  CAUSAS_FALLA,
  CLAVES_CAUSAS,
  afectaDiseno,
  textoCausa,
  exigirEvaluable,
  exigirCausaCambiable,
} = require("../../src/dominio/evaluacionFalla");
const { cambioPorFalla } = require("../../src/dominio/comercialEntrega");

// Fase 7b (fila 6.5): la falla se evalúa antes de ir a diseño; solo la causa "diseño" la lleva.
describe("evaluación de la falla", () => {
  test("las 7 causas; solo diseño afecta el diseño", () => {
    expect(CLAVES_CAUSAS).toEqual([
      "diseno",
      "fabricacion",
      "instalacion",
      "operacion",
      "desgaste",
      "componente_proveedor",
      "otra",
    ]);
    expect(CAUSAS_FALLA.filter((c) => afectaDiseno(c.clave)).map((c) => c.clave)).toEqual([
      "diseno",
    ]);
    expect(textoCausa("componente_proveedor")).toBe("Componente o proveedor");
    expect(textoCausa("x")).toBeNull();
  });

  test("sin hallazgos no se evalúa", () => {
    expect(() => exigirEvaluable({ numero_reporte: "RST-1", hallazgos: " " })).toThrow(/RST-1/);
    expect(() => exigirEvaluable({ numero_reporte: "RST-1", hallazgos: "Fuga" })).not.toThrow();
  });

  test("con el cambio creado, la causa sigue siendo diseño", () => {
    const cambio = { numero: 2, codigo_expediente: "EXP-9" };
    expect(() => exigirCausaCambiable(cambio, "fabricacion")).toThrow(/cambio N° 2 .*EXP-9/);
    expect(() => exigirCausaCambiable(cambio, "diseno")).not.toThrow();
    expect(() => exigirCausaCambiable(null, "fabricacion")).not.toThrow();
  });

  test("el análisis técnico llega al motivo del cambio de diseño", () => {
    const base = { id: 1, numero_reporte: "RST-1", motivo: "Baja pureza", hallazgos: "V-3" };
    expect(cambioPorFalla({ ...base, analisis_falla: " Manifold " }).motivo).toBe(
      "Falla en campo RST-1: Baja pureza. Análisis técnico: Manifold"
    );
    expect(cambioPorFalla(base).motivo).toBe("Falla en campo RST-1: Baja pureza");
  });
});
