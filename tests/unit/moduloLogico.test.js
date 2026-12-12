const {
  evaluar,
  faltaParaAprobar,
  normalizar,
  normalizarPruebas,
  CAMPOS,
  PRUEBAS,
  CLAVES_PRUEBAS,
} = require("../../src/dominio/moduloLogico");

const completo = () => ({
  aplica: "si",
  marca_modelo: "Siemens LOGO 8",
  version_hardware: "0BA8",
  version_software: "LOGO Soft Comfort 8.3",
  archivo_programa: "psa-250.lsc",
  version_programa: "v3",
  responsable_id: 5,
  fecha_carga: "2026-11-07",
  respaldo: "si",
  respaldo_ubicacion: "Drive del expediente",
  control_acceso: "si",
  control_acceso_metodo: "Contraseña",
  prueba_secuencia: "si",
  prueba_registro: "Registro 9",
  resultado: "conforme",
  aprobado_por: 7,
});

// Las 6 pruebas de funciones con resultado y "Cumple: Sí" (Fase 6e).
const pruebas = (cambios = {}) =>
  CLAVES_PRUEBAS.map((funcion) => ({
    funcion,
    resultado_obtenido: "Conforme al diseño",
    cumple: "si",
    ...(cambios[funcion] || {}),
  }));

describe("evaluar (módulo lógico, FO-ID-001)", () => {
  test("sin configuración o sin respuesta: falta decir si aplica", () => {
    [null, {}, { aplica: null }].forEach((config) => {
      expect(evaluar(config)).toEqual({
        ok: false,
        aplica: null,
        faltan: [{ campo: "aplica", etiqueta: "Indicar si el equipo lleva módulo lógico" }],
      });
    });
  });

  test("no aplica: no pide nada más", () => {
    expect(evaluar({ aplica: "no" })).toEqual({ ok: true, aplica: "no", faltan: [] });
  });

  test("aplica y está completo, respaldado, probado y conforme", () => {
    expect(evaluar(completo(), pruebas())).toEqual({ ok: true, aplica: "si", faltan: [] });
  });

  test("aplica sin datos: pide los 7 datos, las 3 respuestas, el resultado, las 6 pruebas y la aprobación", () => {
    const { ok, faltan } = evaluar({ aplica: "si" });
    expect(ok).toBe(false);
    expect(faltan.map((f) => f.campo)).toEqual([
      "marca_modelo",
      "version_hardware",
      "version_software",
      "archivo_programa",
      "version_programa",
      "responsable_id",
      "fecha_carga",
      "respaldo",
      "control_acceso",
      "prueba_secuencia",
      "resultado",
      "prueba_arranque",
      "prueba_ciclo_psa",
      "prueba_parada",
      "prueba_falla_alimentacion",
      "prueba_alarmas",
      "prueba_recuperacion",
      "aprobacion",
    ]);
  });

  test("respaldo y prueba de secuencia deben ser Sí; el control de acceso puede ser No", () => {
    const c = { ...completo(), respaldo: "no", prueba_secuencia: "no", control_acceso: "no" };
    expect(evaluar(c, pruebas()).faltan).toEqual([
      { campo: "respaldo", etiqueta: "Respaldo del programa: Sí" },
      { campo: "prueba_secuencia", etiqueta: "Prueba de secuencia lógica: Sí" },
    ]);
  });

  test("una respuesta Sí pide su detalle", () => {
    const c = { ...completo(), respaldo_ubicacion: " ", control_acceso_metodo: null };
    expect(evaluar(c, pruebas()).faltan.map((f) => f.campo)).toEqual([
      "respaldo_ubicacion",
      "control_acceso_metodo",
    ]);
  });

  test("resultado no conforme falta", () => {
    expect(evaluar({ ...completo(), resultado: "no_conforme" }, pruebas()).faltan).toEqual([
      { campo: "resultado", etiqueta: "Resultado de la prueba funcional: conforme" },
    ]);
  });
});

describe("pruebas de funciones y aprobación (Fase 6e)", () => {
  test("son las 6 del FO-ID-001, con método y resultado esperado", () => {
    expect(PRUEBAS.map((p) => p.funcion)).toEqual([
      "Arranque controlado",
      "Ciclo PSA",
      "Parada normal",
      "Respuesta ante falla de alimentación",
      "Alarmas / señales",
      "Recuperación posterior a falla",
    ]);
    expect(PRUEBAS.every((p) => p.metodo && p.esperado)).toBe(true);
    // caben en pruebas_modulo_logico.funcion (VARCHAR 40)
    expect(CLAVES_PRUEBAS.every((c) => c.length <= 40)).toBe(true);
  });

  test("cada prueba pide su resultado obtenido y «Cumple: Sí»", () => {
    const p = pruebas({
      arranque: { resultado_obtenido: " " },
      alarmas: { cumple: "no" },
      parada: { cumple: null },
    }).filter((x) => x.funcion !== "recuperacion");
    expect(evaluar(completo(), p).faltan).toEqual([
      { campo: "prueba_arranque", etiqueta: "Prueba «Arranque controlado»: resultado obtenido" },
      { campo: "prueba_parada", etiqueta: "Prueba «Parada normal»: cumple Sí" },
      { campo: "prueba_alarmas", etiqueta: "Prueba «Alarmas / señales»: cumple Sí" },
      {
        campo: "prueba_recuperacion",
        etiqueta: "Prueba «Recuperación posterior a falla»: resultado obtenido",
      },
    ]);
  });

  test("sin la aprobación del Director falta solo eso", () => {
    expect(evaluar({ ...completo(), aprobado_por: null }, pruebas()).faltan).toEqual([
      { campo: "aprobacion", etiqueta: "Aprobación del Director de Operaciones y Producción" },
    ]);
  });

  test("sin módulo lógico no se piden pruebas ni aprobación", () => {
    expect(evaluar({ aplica: "no" }, []).ok).toBe(true);
  });

  test("para aprobar falta todo lo demás, no la aprobación; sin módulo no se aprueba", () => {
    expect(faltaParaAprobar({ ...completo(), aprobado_por: null }, pruebas())).toEqual([]);
    expect(
      faltaParaAprobar({ ...completo(), aprobado_por: null }, []).map((f) => f.campo)
    ).toHaveLength(6);
    [null, { aplica: "no" }].forEach((config) => {
      expect(faltaParaAprobar(config, [])).toEqual([
        { campo: "aplica", etiqueta: "Solo se aprueba un equipo que lleva módulo lógico" },
      ]);
    });
  });
});

describe("normalizar", () => {
  test("vacío = sin dato y solo los campos que llegan", () => {
    expect(normalizar({ aplica: "si", marca_modelo: "", otro: "x" })).toEqual({
      aplica: "si",
      marca_modelo: null,
    });
  });

  test("el detalle de una respuesta que no es Sí no se guarda", () => {
    expect(
      normalizar({ respaldo: "no", respaldo_ubicacion: "Drive", control_acceso: "si" })
    ).toEqual({ respaldo: "no", respaldo_ubicacion: null, control_acceso: "si" });
  });

  test("los campos son los de la tabla", () => {
    expect(CAMPOS).toHaveLength(15);
  });

  test("pruebas: vacío = sin dato y el texto sin espacios de más", () => {
    expect(
      normalizarPruebas([
        { funcion: "arranque", resultado_obtenido: "  Arranca  ", cumple: "si" },
        { funcion: "parada", resultado_obtenido: "", cumple: "" },
      ])
    ).toEqual([
      { funcion: "arranque", resultado_obtenido: "Arranca", cumple: "si" },
      { funcion: "parada", resultado_obtenido: null, cumple: null },
    ]);
  });
});
