const { evaluar, normalizar, CAMPOS } = require("../../src/dominio/moduloLogico");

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
});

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
    expect(evaluar(completo())).toEqual({ ok: true, aplica: "si", faltan: [] });
  });

  test("aplica sin datos: pide los 7 datos, las 3 respuestas y el resultado", () => {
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
    ]);
  });

  test("respaldo y prueba de secuencia deben ser Sí; el control de acceso puede ser No", () => {
    const c = { ...completo(), respaldo: "no", prueba_secuencia: "no", control_acceso: "no" };
    expect(evaluar(c).faltan).toEqual([
      { campo: "respaldo", etiqueta: "Respaldo del programa: Sí" },
      { campo: "prueba_secuencia", etiqueta: "Prueba de secuencia lógica: Sí" },
    ]);
  });

  test("una respuesta Sí pide su detalle", () => {
    const c = { ...completo(), respaldo_ubicacion: " ", control_acceso_metodo: null };
    expect(evaluar(c).faltan.map((f) => f.campo)).toEqual([
      "respaldo_ubicacion",
      "control_acceso_metodo",
    ]);
  });

  test("resultado no conforme falta", () => {
    expect(evaluar({ ...completo(), resultado: "no_conforme" }).faltan).toEqual([
      { campo: "resultado", etiqueta: "Resultado de la prueba funcional: conforme" },
    ]);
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
});
