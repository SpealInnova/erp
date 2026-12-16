const t = require("../../src/dominio/trazabilidadDiseno");
const {
  ErrorRestriccionesFaltantes,
  ErrorTransferenciaYaRecibida,
} = require("../../src/dominio/erroresTrazabilidad");

describe("trazabilidadDiseno (Fase 3b)", () => {
  describe("restriccionesPara", () => {
    test("aprobar con restricciones exige escribirlas", () => {
      expect(() => t.restriccionesPara("aprobado_con_restricciones", "  ")).toThrow(
        ErrorRestriccionesFaltantes
      );
      expect(() => t.restriccionesPara("aprobado_con_restricciones", null)).toThrow();
      expect(t.restriccionesPara("aprobado_con_restricciones", "  Solo 30 psi ")).toBe(
        "Solo 30 psi"
      );
    });

    test("en los demás estados no se guardan", () => {
      expect(t.restriccionesPara("aprobado", "algo")).toBeNull();
      expect(t.restriccionesPara("pendiente", "")).toBeNull();
    });
  });

  describe("versionAlDecidir", () => {
    const decidir = (datos) =>
      t.versionAlDecidir({
        estadoAnterior: "pendiente",
        estadoNuevo: "aprobado",
        versionDelCambio: null,
        versionVigente: 1,
        ...datos,
      });

    test("sube la vigente al pasar a aprobado", () => {
      expect(decidir({})).toBe(2);
      expect(decidir({ versionVigente: 4 })).toBe(5);
      expect(decidir({ estadoAnterior: null, versionVigente: null })).toBe(2);
    });

    test("no sube si no se aprueba, si ya estaba aprobado o si el cambio ya dejó versión", () => {
      expect(decidir({ estadoNuevo: "rechazado" })).toBeNull();
      expect(decidir({ estadoAnterior: "aprobado" })).toBeNull();
      expect(decidir({ estadoAnterior: "rechazado", versionDelCambio: 2 })).toBeNull();
    });
  });

  test("esVersionAnterior: sin versión no cuenta", () => {
    expect(t.esVersionAnterior(1, 2)).toBe(true);
    expect(t.esVersionAnterior(2, 2)).toBe(false);
    expect(t.esVersionAnterior(null, 2)).toBe(false);
    expect(t.esVersionAnterior(undefined, 2)).toBe(false);
  });

  test("conVersionAnterior agrupa las líneas por requisición y deja lo de la versión nueva", () => {
    const req = (id, version) => ({
      requisicion_id: id,
      numero_requisicion: `REQ-${id}`,
      proyecto_id: 7,
      codigo_pry: "PRY-7",
      version_diseno: version,
    });
    const r = t.conVersionAnterior(3, {
      lineas: [req(1, 2), req(1, 1), req(2, 3), req(3, null)],
      equipos: [
        { id: 10, numero_serie: "SN-10", proyecto_id: 7, codigo_pry: "PRY-7", version_diseno: 2 },
        { id: 11, numero_serie: "SN-11", proyecto_id: 7, codigo_pry: "PRY-7", version_diseno: 3 },
      ],
    });
    expect(r.requisiciones).toEqual([
      {
        id: 1,
        numero_requisicion: "REQ-1",
        proyecto_id: 7,
        codigo_pry: "PRY-7",
        version_diseno: 1,
        lineas: 2,
      },
    ]);
    expect(r.equipos.map((q) => q.numero_serie)).toEqual(["SN-10"]);
    expect(t.conVersionAnterior(null, { lineas: [req(1, 1)] })).toEqual({
      requisiciones: [],
      equipos: [],
    });
  });

  test("exigirSinRecibir: se confirma una vez y el error dice quién recibió", () => {
    expect(() => t.exigirSinRecibir({ recibido_en: null })).not.toThrow();
    const recibida = { recibido_en: "2026-12-09 10:00", recibido_por_nombre: "Ana" };
    expect(() => t.exigirSinRecibir(recibida)).toThrow(ErrorTransferenciaYaRecibida);
    expect(() => t.exigirSinRecibir(recibida)).toThrow(/por Ana/);
  });

  test("soloLigaPorRevisar: solo ese dato y solo si aún no lo tiene", () => {
    expect(t.soloLigaPorRevisar({ area: "compras" }, { area: null }, "area")).toBe(true);
    expect(t.soloLigaPorRevisar({ area: "compras" }, { area: "calidad" }, "area")).toBe(false);
    expect(
      t.soloLigaPorRevisar({ area: "compras", fecha: "2026-12-09" }, { area: null }, "area")
    ).toBe(false);
    expect(t.soloLigaPorRevisar({ metodo: "x" }, { area: null }, "area")).toBe(false);
  });

  test("listas cerradas: claves únicas y texto de cada una", () => {
    [t.AREAS_TRANSFERENCIA, t.METODOS_TRANSFERENCIA, t.ETAPAS_REVISION, t.TECNOLOGIAS].forEach(
      (lista) => expect(new Set(lista.map((x) => x.clave)).size).toBe(lista.length)
    );
    expect(t.CLAVES_AREAS).toContain("servicio_tecnico");
    expect(t.textoDe(t.AREAS_TRANSFERENCIA, "almacen")).toBe("Almacén");
    expect(t.textoDe(t.AREAS_TRANSFERENCIA, "otra")).toBeNull();
  });
});

// Fase 7b (fila 4.2): el diseño se identifica por código, modelo y versión.
describe("identificación del diseño (Fase 7b)", () => {
  test("código · modelo · Rev. N, sin lo que falte", () => {
    expect(
      t.identificacionDiseno({ codigo_diseno: "SP-1", modelo: "PSA-30", version_diseno: 3 })
    ).toBe("SP-1 · PSA-30 · Rev. 3");
    expect(
      t.identificacionDiseno({ codigo_diseno: " ", modelo: "PSA-30", version_diseno: 1 })
    ).toBe("PSA-30 · Rev. 1");
    expect(t.identificacionDiseno({})).toBe("");
  });

  test("el código se compara sin mayúsculas, tildes ni espacios de más", () => {
    expect(t.claveCodigoDiseno("  SP-Óxi  30 ")).toBe(t.claveCodigoDiseno("sp-oxi 30"));
    expect(t.claveCodigoDiseno("SP-1")).not.toBe(t.claveCodigoDiseno("SP-2"));
  });
});
