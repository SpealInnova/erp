const {
  CARGOS_OPERARIOS,
  esOperario,
  rutaPermitidaAOperario,
  normalizarDocumento,
  identificadorDeLogin,
} = require("../../src/dominio/operarios");

describe("Operarios (Fase 8a)", () => {
  test("los dos cargos de operario, escritos de cualquier forma", () => {
    expect(CARGOS_OPERARIOS).toEqual(["Operario de Planta", "Técnico Mantenimiento y Ensamble"]);
    expect(esOperario({ cargo: "Operario de Planta" })).toBe(true);
    expect(esOperario({ cargo: " tecnico  mantenimiento y ENSAMBLE " })).toBe(true);
    expect(esOperario({ cargo: "Director de Operaciones y Producción" })).toBe(false);
    expect(esOperario({ cargo: null })).toBe(false);
    expect(esOperario(null)).toBe(false);
  });

  test("el operario solo llega a su perfil, sus avisos y sus tareas", () => {
    expect(rutaPermitidaAOperario("GET", "/auth/perfil")).toBe(true);
    expect(rutaPermitidaAOperario("POST", "/auth/perfil")).toBe(false);
    expect(rutaPermitidaAOperario("GET", "/notificaciones")).toBe(true);
    expect(rutaPermitidaAOperario("PATCH", "/notificaciones/4/leida")).toBe(true);
    expect(rutaPermitidaAOperario("GET", "/produccion/mis-tareas")).toBe(true);
    expect(rutaPermitidaAOperario("POST", "/produccion/mis-tareas/12/periodos")).toBe(true);
    expect(rutaPermitidaAOperario("GET", "/produccion/mis-tareas/?periodo=hoy")).toBe(true);
    for (const ruta of [
      "/produccion/operarios",
      "/produccion/mis-tareasx",
      "/clientes",
      "/cotizaciones/3",
      "/ordenes-compra",
      "/tableros/gerencial",
      "/usuarios",
      "/archivos-adjuntos",
      "/proyectos/1/actividades",
      "/notificacionesx",
    ]) {
      expect(rutaPermitidaAOperario("GET", ruta)).toBe(false);
    }
  });

  test("el login reconoce el correo o el documento sin puntos ni espacios", () => {
    expect(identificadorDeLogin(" ana@speal.test ")).toEqual({
      tipo: "correo",
      valor: "ana@speal.test",
    });
    expect(identificadorDeLogin("1.023.456.789")).toEqual({
      tipo: "documento",
      valor: "1023456789",
    });
    expect(identificadorDeLogin(" 80 123-456 ")).toEqual({ tipo: "documento", valor: "80123456" });
    expect(normalizarDocumento("pe-12.ab")).toBe("PE12AB");
  });
});
