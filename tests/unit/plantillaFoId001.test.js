const {
  PLANIFICACION,
  SECCIONES,
  CLAVES_SECCIONES,
  filasDe,
} = require("../../src/dominio/plantillaFoId001");
const { CLAVES_AREAS, CLAVES_METODOS } = require("../../src/dominio/trazabilidadDiseno");

describe("plantilla del FO-ID-001 (Fase 6d)", () => {
  test("la planificación trae los 4 textos del formato", () => {
    expect(Object.keys(PLANIFICACION)).toEqual([
      "motivo_documentacion",
      "etapas_aplicables",
      "recursos_requeridos",
      "criterios_aceptacion_generales",
    ]);
    Object.values(PLANIFICACION).forEach((texto) => expect(texto.length).toBeGreaterThan(10));
  });

  test("las secciones y sus filas: las del formato", () => {
    expect(CLAVES_SECCIONES).toEqual([
      "requisitos",
      "salidas",
      "validaciones",
      "riesgos",
      "transferencias",
    ]);
    const cuantas = Object.fromEntries(CLAVES_SECCIONES.map((s) => [s, SECCIONES[s].filas.length]));
    // 14 de Entradas más 4 datos técnicos de Identificación
    expect(cuantas).toEqual({
      requisitos: 18,
      salidas: 12,
      validaciones: 6,
      riesgos: 10,
      transferencias: 8,
    });
  });

  test("el responsable de diseño queda en las secciones que lo piden", () => {
    expect(filasDe("salidas", 7).every((f) => f.responsable_id === 7)).toBe(true);
    expect(filasDe("riesgos", 7).every((f) => f.responsable_id === 7)).toBe(true);
    expect(filasDe("requisitos", 7).some((f) => "responsable_id" in f)).toBe(false);
  });

  test("un dato con espacios por llenar queda vacío", () => {
    const validaciones = filasDe("validaciones", 7);
    expect(validaciones[0].evidencia).toBeNull(); // "Protocolo No. ___"
    expect(validaciones[1].condicion_prueba).toBeNull(); // "Duración: ___ horas"
    expect(validaciones[2].evidencia).toBe("Checklist seguridad");
    filasDe("validaciones", 7).forEach((f) =>
      Object.values(f).forEach((v) => expect(String(v)).not.toMatch(/___/))
    );
  });

  test("las listas del ERP: fuentes, severidad, probabilidad, áreas y métodos", () => {
    const fuentes = new Set(filasDe("requisitos", 1).map((f) => f.fuente));
    fuentes.forEach((f) => expect([null, "cliente", "norma", "legal", "interno"]).toContain(f));
    filasDe("riesgos", 1).forEach((f) => {
      expect(["1", "2", "3", "4", "5"]).toContain(f.severidad);
      expect(["1", "2", "3", "4", "5"]).toContain(f.probabilidad);
      expect(f.aceptable).toBeUndefined();
    });
    filasDe("transferencias", 1).forEach((f) => {
      expect(CLAVES_AREAS).toContain(f.area);
      expect(CLAVES_METODOS).toContain(f.metodo);
    });
    filasDe("validaciones", 1).forEach((f) =>
      expect([null, "fat", "prueba_sitio", "simulacion", "revision_cliente"]).toContain(f.metodo)
    );
    expect(filasDe("salidas", 1).every((f) => f.estado === "en_elaboracion")).toBe(true);
  });
});
