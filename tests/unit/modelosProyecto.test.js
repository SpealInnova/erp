const modelos = require("../../src/dominio/modelosProyecto");
const { ErrorModeloNoCabe } = require("../../src/dominio/erroresModelos");

// Modelos del proyecto, equipos y FAT por equipo (Fase 3a, decisiones del 2026-12-09).
describe("modelos del proyecto", () => {
  const linea = (extra = {}) => ({
    id: 1,
    expediente_id: 10,
    codigo_expediente: "EXP-10",
    cantidad: 2,
    estado_liberacion: "aprobado",
    ...extra,
  });

  test("la clave del modelo ignora tildes, mayúsculas y espacios de más", () => {
    expect(modelos.claveModelo("  Generador  ÓX-50 ")).toBe(modelos.claveModelo("generador ox-50"));
    expect(modelos.claveModelo("OX-50")).not.toBe(modelos.claveModelo("OX-60"));
  });

  test("un expediente rechazado no se usa en un proyecto", () => {
    expect(() =>
      modelos.exigirExpedienteUsable({ codigo_expediente: "EXP-1", estado_liberacion: "rechazado" })
    ).toThrow(ErrorModeloNoCabe);
    expect(() => modelos.exigirExpedienteUsable({ estado_liberacion: "pendiente" })).not.toThrow();
  });

  test("la cantidad no baja de los equipos registrados", () => {
    expect(() => modelos.exigirCantidad(linea(), 1, 2)).toThrow(/ya tiene 2 equipos registrados/);
    expect(() => modelos.exigirCantidad(linea(), 2, 2)).not.toThrow();
  });

  test("no se quita un modelo con equipos o con compras de su BOM", () => {
    expect(() => modelos.exigirQuitable(linea(), { registrados: 1, pedidas: 0 })).toThrow(
      /equipos registrados/
    );
    expect(() => modelos.exigirQuitable(linea(), { registrados: 0, pedidas: 3 })).toThrow(
      /requisiciones/
    );
    expect(() => modelos.exigirQuitable(linea(), { registrados: 0, pedidas: 0 })).not.toThrow();
  });

  test("los equipos se registran con el expediente liberado y hasta la cantidad", () => {
    expect(() =>
      modelos.exigirPuedeRegistrarEquipo(linea({ estado_liberacion: "pendiente" }), 0)
    ).toThrow(/aún no está liberado/);
    expect(() => modelos.exigirPuedeRegistrarEquipo(linea(), 2)).toThrow(/sube la cantidad/);
    expect(() => modelos.exigirPuedeRegistrarEquipo(linea(), 1)).not.toThrow();
    expect(() =>
      modelos.exigirPuedeRegistrarEquipo(
        linea({ estado_liberacion: "aprobado_con_restricciones" }),
        0
      )
    ).not.toThrow();
  });

  test("cuenta la última FAT de cada equipo (por fecha y, a igual fecha, la última creada)", () => {
    const ultimas = modelos.ultimaFatPorEquipo([
      { id: 1, equipo_id: 5, fecha: "2026-12-01", resultado: "no_conforme" },
      { id: 3, equipo_id: 5, fecha: "2026-12-03", resultado: "conforme" },
      { id: 2, equipo_id: 5, fecha: "2026-12-02", resultado: "no_conforme" },
      { id: 4, equipo_id: 6, fecha: "2026-12-03", resultado: "conforme" },
      { id: 7, equipo_id: 6, fecha: "2026-12-03", resultado: "no_conforme" },
    ]);
    expect(ultimas.get(5).id).toBe(3);
    expect(ultimas.get(6).resultado).toBe("no_conforme");
  });

  describe("hechos de las fases", () => {
    const equipos = [
      { id: 21, expediente_id: 10 },
      { id: 22, expediente_id: 10 },
    ];

    test("sin modelos no hay nada", () => {
      expect(modelos.estadoDeModelos({ lineas: [], equipos: [], fats: [] })).toMatchObject({
        expediente_liberado: null,
        equipo: null,
        fat_conforme: null,
        avance: [],
      });
    });

    test("liberado solo si todos los modelos lo están", () => {
      const lineas = [linea(), linea({ id: 2, expediente_id: 11, estado_liberacion: "pendiente" })];
      expect(modelos.estadoDeModelos({ lineas, equipos: [], fats: [] }).expediente_liberado).toBe(
        null
      );
      lineas[1].estado_liberacion = "aprobado_con_restricciones";
      expect(modelos.estadoDeModelos({ lineas, equipos: [], fats: [] }).expediente_liberado).toBe(
        10
      );
    });

    test("equipos: todos los planeados registrados", () => {
      const uno = modelos.estadoDeModelos({ lineas: [linea()], equipos: [equipos[0]], fats: [] });
      expect(uno.equipo).toBeNull();
      expect(uno.avance).toEqual([{ linea_id: 1, registrados: 1, faltan: 1, fat_conformes: 0 }]);
      const dos = modelos.estadoDeModelos({ lineas: [linea()], equipos, fats: [] });
      expect(dos.equipo).toBe(21);
    });

    test("FAT: la última de cada equipo debe ser conforme", () => {
      const fats = [
        { id: 1, equipo_id: 21, fecha: "2026-12-01", resultado: "conforme" },
        { id: 2, equipo_id: 22, fecha: "2026-12-01", resultado: "no_conforme" },
      ];
      const antes = modelos.estadoDeModelos({ lineas: [linea()], equipos, fats });
      expect(antes.fat_conforme).toBeNull();
      expect(antes.avance[0].fat_conformes).toBe(1);
      // repetir la prueba del segundo equipo: cuenta la última
      fats.push({ id: 3, equipo_id: 22, fecha: "2026-12-02", resultado: "conforme" });
      expect(modelos.estadoDeModelos({ lineas: [linea()], equipos, fats }).fat_conforme).toBe(21);
    });

    test("un equipo que falta por registrar deja la FAT pendiente", () => {
      const fats = [{ id: 1, equipo_id: 21, fecha: "2026-12-01", resultado: "conforme" }];
      expect(
        modelos.estadoDeModelos({ lineas: [linea()], equipos: [equipos[0]], fats }).fat_conforme
      ).toBeNull();
    });
  });
});
