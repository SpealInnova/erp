const {
  TIPOS,
  conProyecto,
  seEntrega,
  problemasCabecera,
} = require("../../src/dominio/tiposRequisicion");
const { ESTADOS, estadoLinea, validarDecision } = require("../../src/dominio/cuarentena");
const {
  nivelPara,
  puedeAprobar,
  validarNivel,
  exigirQuitable,
} = require("../../src/dominio/nivelesAprobacion");
const { crearRequisicionSchema } = require("../../src/validaciones/requisicionesSchemas");

// Fase 7c (retroalimentación de Calidad, decisiones del 2026-12-16): tipo de requisición y centro
// de costo (fila 5.2), inspección al recibir (5.6) y niveles de aprobación de OC por monto.

describe("tipo de requisición y centro de costo", () => {
  const campos = (problemas) => problemas.map((p) => p.campo);

  test("la de proyecto lleva proyecto y no centro; las demás, centro y no proyecto", () => {
    expect(problemasCabecera({ tipo: "proyecto", proyecto_id: 1 })).toEqual([]);
    expect(campos(problemasCabecera({ tipo: "proyecto" }))).toEqual(["proyecto_id"]);
    expect(
      campos(problemasCabecera({ tipo: "proyecto", proyecto_id: 1, centro_costo_id: 2 }))
    ).toEqual(["centro_costo_id"]);
    for (const tipo of ["reposicion", "mantenimiento", "administrativa"]) {
      expect(problemasCabecera({ tipo, centro_costo_id: 2 })).toEqual([]);
      expect(campos(problemasCabecera({ tipo }))).toEqual(["centro_costo_id"]);
      expect(campos(problemasCabecera({ tipo, proyecto_id: 1, centro_costo_id: 2 }))).toEqual([
        "proyecto_id",
      ]);
    }
  });

  test("la reposición se compra: no sale del almacén ni se entrega", () => {
    expect(
      campos(problemasCabecera({ tipo: "reposicion", centro_costo_id: 2, procedencia: "almacen" }))
    ).toEqual(["procedencia"]);
    expect(
      problemasCabecera({ tipo: "mantenimiento", centro_costo_id: 2, procedencia: "almacen" })
    ).toEqual([]);
    expect(seEntrega(TIPOS.REPOSICION)).toBe(false);
    expect([TIPOS.PROYECTO, TIPOS.MANTENIMIENTO, TIPOS.ADMINISTRATIVA].every(seEntrega)).toBe(true);
    expect(conProyecto(TIPOS.PROYECTO)).toBe(true);
    expect(conProyecto(TIPOS.ADMINISTRATIVA)).toBe(false);
  });

  test("el esquema toma el tipo de 'reposicion: true' (antes de la 7c) o 'proyecto' por omisión", () => {
    const base = {
      numero_requisicion: "R-1",
      procedencia: "nacional",
      items: [{ descripcion: "Cable", cantidad: 1, unidad: "m" }],
    };
    expect(crearRequisicionSchema.parse({ ...base, proyecto_id: 3 }).tipo).toBe("proyecto");
    expect(
      crearRequisicionSchema.parse({ ...base, reposicion: true, centro_costo_id: 1 })
    ).toMatchObject({ tipo: "reposicion", proyecto_id: null, centro_costo_id: 1 });
    expect(crearRequisicionSchema.safeParse({ ...base }).success).toBe(false);
    expect(
      crearRequisicionSchema.safeParse({
        ...base,
        reposicion: true,
        tipo: "mantenimiento",
        centro_costo_id: 1,
      }).success
    ).toBe(false);
  });
});

describe("cuarentena (inspección al recibir)", () => {
  const linea = { cantidad: 4, descripcion: "Filtro", unidad: "und", decidido_en: null };

  test("lo aceptado más lo rechazado es lo recibido; rechazar pide motivo", () => {
    expect(validarDecision(linea, { cantidad_aceptada: 4, cantidad_rechazada: 0 })).toEqual({
      aceptada: 4,
      rechazada: 0,
      motivo: null,
      observaciones: null,
    });
    expect(
      validarDecision(linea, {
        cantidad_aceptada: 3,
        cantidad_rechazada: 1,
        motivo_rechazo: " Empaque roto ",
        observaciones: "",
      })
    ).toMatchObject({ aceptada: 3, rechazada: 1, motivo: "Empaque roto", observaciones: null });
    expect(() => validarDecision(linea, { cantidad_aceptada: 3, cantidad_rechazada: 0 })).toThrow(
      /debe ser lo recibido/
    );
    expect(() => validarDecision(linea, { cantidad_aceptada: 5, cantidad_rechazada: -1 })).toThrow(
      /negativas/
    );
    expect(() => validarDecision(linea, { cantidad_aceptada: 0, cantidad_rechazada: 4 })).toThrow(
      /motivo/
    );
  });

  test("se decide una sola vez (409) y el estado sale de la decisión", () => {
    const decidida = {
      ...linea,
      decidido_en: new Date(),
      cantidad_aceptada: 4,
      cantidad_rechazada: 0,
    };
    expect(() =>
      validarDecision(decidida, { cantidad_aceptada: 4, cantidad_rechazada: 0 })
    ).toThrow(/ya se decidió/);
    expect(estadoLinea(linea)).toBe(ESTADOS.EN_CUARENTENA);
    expect(estadoLinea(decidida)).toBe(ESTADOS.ACEPTADA);
    expect(estadoLinea({ ...decidida, cantidad_aceptada: 0, cantidad_rechazada: 4 })).toBe(
      ESTADOS.RECHAZADA
    );
    expect(estadoLinea({ ...decidida, cantidad_aceptada: 3, cantidad_rechazada: 1 })).toBe(
      ESTADOS.PARCIAL
    );
  });
});

describe("niveles de aprobación de OC", () => {
  const niveles = [
    { id: 1, monto_desde: 0, cargo: "Director Administrativo y Financiero" },
    { id: 2, monto_desde: 20000000, cargo: "Director de Operaciones y Producción" },
  ];
  const usuario = (cargo, extra = {}) => ({ id: 9, rol: "tester", cargo, activo: 1, ...extra });

  test("el nivel es el de mayor monto que no pasa el total (al centavo)", () => {
    expect(nivelPara(niveles, 0).id).toBe(1);
    expect(nivelPara(niveles, 19999999.99).id).toBe(1);
    expect(nivelPara(niveles, 20000000).id).toBe(2);
    expect(nivelPara([], 100)).toBeNull();
  });

  test("aprueba el cargo del nivel (sin tildes ni mayúsculas), el admin o el Gerente General", () => {
    expect(puedeAprobar(usuario(" director administrativo y financiero "), niveles[0])).toBe(true);
    expect(puedeAprobar(usuario("Director Administrativo y Financiero"), niveles[1])).toBe(false);
    expect(puedeAprobar(usuario("Gerente General"), niveles[1])).toBe(true);
    expect(puedeAprobar(usuario(null, { rol: "admin" }), null)).toBe(true);
    expect(puedeAprobar(usuario("Gerente General", { activo: 0 }), niveles[0])).toBe(false);
  });

  test("el cargo es del catálogo, el monto no se repite y el nivel desde $0 se queda", () => {
    expect(validarNivel(niveles, { monto_desde: 5000000, cargo: "jefe de proyectos" })).toEqual({
      monto_desde: 5000000,
      cargo: "Jefe de Proyectos",
      descuento_desde: null,
      margen_hasta: null,
    });
    expect(() => validarNivel(niveles, { monto_desde: 1, cargo: "Cargo inventado" })).toThrow(
      /catálogo/
    );
    expect(() =>
      validarNivel(niveles, { monto_desde: 20000000, cargo: "Gerente General" })
    ).toThrow();
    expect(() =>
      validarNivel(niveles, { id: 1, monto_desde: 100, cargo: "Gerente General" })
    ).toThrow();
    expect(() => exigirQuitable(niveles[0])).toThrow();
    expect(() => exigirQuitable(niveles[1])).not.toThrow();
  });
});
