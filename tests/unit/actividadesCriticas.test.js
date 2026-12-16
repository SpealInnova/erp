const fs = require("fs");
const path = require("path");
const criticas = require("../../src/dominio/actividadesCriticas");
const { CATALOGO_ACTIVIDADES_PROYECTO } = require("../../src/dominio/actividadesCatalogoProyecto");
const { actividadConDocumento } = require("../../src/dominio/requisitosDeFase");
const { PERMISOS } = require("../../src/dominio/permisos");

describe("actividades críticas (Fase 7a)", () => {
  test("cada crítica existe en la plantilla, una sola vez, y ninguna se marca sola", () => {
    const claves = criticas.ACTIVIDADES_CRITICAS.map((c) => `${c.fase}|${c.descripcion}`);
    expect(new Set(claves).size).toBe(15);
    for (const critica of criticas.ACTIVIDADES_CRITICAS) {
      expect(
        CATALOGO_ACTIVIDADES_PROYECTO.some(
          (a) => a.fase === critica.fase && a.descripcion === critica.descripcion
        )
      ).toBe(true);
      expect(actividadConDocumento({ ...critica, origen: "plantilla" })).toBeNull();
    }
  });

  test("la migración 120 marca las mismas que la lista", () => {
    const sql = fs.readFileSync(
      path.join(__dirname, "../../migrations/120_actividades_criticas_existentes.sql"),
      "utf8"
    );
    const lista = sql.slice(
      sql.indexOf("(a.fase, a.descripcion) IN"),
      sql.indexOf("AND p.deleted_at")
    );
    const pares = [...lista.matchAll(/\('([a-z_]+)', '([^']+)'\)/g)].map((m) => `${m[1]}|${m[2]}`);
    expect(pares.sort()).toEqual(
      criticas.ACTIVIDADES_CRITICAS.map((c) => `${c.fase}|${c.descripcion}`).sort()
    );
  });

  test("la migración 119 tiene las mismas causas de retraso", () => {
    const sql = fs.readFileSync(
      path.join(__dirname, "../../migrations/119_actividades_criticas.sql"),
      "utf8"
    );
    const enumSql = sql
      .match(/ENUM\(([^)]+)\)/)[1]
      .match(/'([a-z]+)'/g)
      .map((v) => v.slice(1, -1));
    expect(enumSql).toEqual(Object.keys(criticas.CAUSAS_RETRASO));
  });

  test("esCriticaDePlantilla compara fase y descripción", () => {
    expect(
      criticas.esCriticaDePlantilla({
        fase: "calidad_fat",
        descripcion: "Realizar prueba de presión",
      })
    ).toBe(true);
    // La de SAT se llama igual con "en sitio" y no es crítica.
    expect(
      criticas.esCriticaDePlantilla({ fase: "sat", descripcion: "Realizar prueba de presión" })
    ).toBe(false);
    expect(
      criticas.esCriticaDePlantilla({ fase: "sat", descripcion: "Firmar acta de instalación" })
    ).toBe(false);
  });

  test("las que se marcan solas no pueden ser críticas", () => {
    expect(
      criticas.puedeSerCritica({ fase: "sat", descripcion: "Firmar acta de instalación" })
    ).toBe(false);
    expect(
      criticas.puedeSerCritica({
        fase: "sat",
        descripcion: "Firmar acta de instalación",
        origen: "manual",
      })
    ).toBe(true);
    expect(criticas.puedeSerCritica({ fase: "sat", descripcion: "Cargar evidencias SAT" })).toBe(
      true
    );
  });

  test("atrasada: hoy después de la fecha de fin (no el mismo día)", () => {
    const hoy = new Date(2026, 11, 15);
    expect(criticas.estaAtrasada(new Date(2026, 11, 14), hoy)).toBe(true);
    expect(criticas.estaAtrasada(new Date(2026, 11, 15), hoy)).toBe(false);
    expect(criticas.estaAtrasada("2026-12-14", hoy)).toBe(true);
    expect(criticas.estaAtrasada("2026-12-16", hoy)).toBe(false);
    expect(criticas.estaAtrasada(null, hoy)).toBe(false);
  });

  test("faltaCausa: la causa siempre y el detalle si es otra", () => {
    expect(criticas.faltaCausa({})).toBe("la causa del retraso");
    expect(criticas.faltaCausa({ causa_retraso: "otra" })).toBe("el detalle de la causa");
    expect(criticas.faltaCausa({ causa_retraso: "otra", causa_retraso_detalle: "  " })).toBe(
      "el detalle de la causa"
    );
    expect(
      criticas.faltaCausa({ causa_retraso: "otra", causa_retraso_detalle: "Paro de transporte" })
    ).toBeNull();
    expect(criticas.faltaCausa({ causa_retraso: "proveedor" })).toBeNull();
  });

  test("estado al finalizar y permiso", () => {
    expect(criticas.estadoAlFinalizar({ es_critica: 1 })).toBe("por_aprobar");
    expect(criticas.estadoAlFinalizar({ es_critica: 0 })).toBe("completada");
    expect(criticas.estaFinalizadaOPorAprobar("por_aprobar")).toBe(true);
    expect(criticas.estaFinalizadaOPorAprobar("en_curso")).toBe(false);
    expect(PERMISOS[criticas.PERMISO_CRITICAS]).toEqual([
      "Director de Operaciones y Producción",
      "Jefe de Proyectos",
    ]);
  });
});
