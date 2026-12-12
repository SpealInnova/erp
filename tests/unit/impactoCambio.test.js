const impacto = require("../../src/dominio/impactoCambio");

const todas = (respuesta = "no") => impacto.CLAVES.map((pregunta) => ({ pregunta, respuesta }));
const datos = {
  documentos_afectados: "Ninguno",
  requiere_verificacion: "si",
  requiere_validacion: "no",
  justificacion_tecnica: "Mejora la confiabilidad del ciclo",
};

describe("impactoCambio (Fase 6c)", () => {
  test("las preguntas son las del FO-ID-001 menos «¿Requiere nueva validación?»", () => {
    expect(impacto.PREGUNTAS).toHaveLength(11);
    expect(new Set(impacto.CLAVES).size).toBe(11);
    expect(impacto.PREGUNTAS[0].texto).toBe("¿Afecta pureza de oxígeno?");
    expect(impacto.PREGUNTAS[10].texto).toBe("¿Requiere actualizar matriz de riesgos?");
    expect(impacto.PREGUNTAS.some((p) => /nueva validación/.test(p.texto))).toBe(false);
    // caben en cambios_diseno_impacto.pregunta (VARCHAR 40)
    expect(impacto.CLAVES.every((c) => c.length <= 40)).toBe(true);
  });

  test("completa: todas respondidas y los 4 datos", () => {
    expect(impacto.evaluar(datos, todas("si"))).toEqual({
      completo: true,
      respondidas: 11,
      total: 11,
      faltan: [],
    });
  });

  test("sin nada: faltan las preguntas y los 4 datos", () => {
    expect(impacto.evaluar({}, []).faltan).toEqual([
      "responder 11 preguntas",
      "documentos afectados (puede ser «Ninguno»)",
      "si requiere verificación",
      "si requiere validación",
      "la justificación técnica",
    ]);
  });

  test("la justificación técnica es obligatoria y las observaciones no (Fase 6e)", () => {
    expect(impacto.evaluar({ ...datos, justificacion_tecnica: " " }, todas()).faltan).toEqual([
      "la justificación técnica",
    ]);
    expect(impacto.evaluar({ ...datos, observaciones: null }, todas()).completo).toBe(true);
  });

  test("una sin responder, en singular; vacía, desconocida o repetida no cuentan", () => {
    const respuestas = todas().slice(1);
    expect(impacto.evaluar(datos, respuestas).faltan).toEqual(["responder 1 pregunta"]);
    const raras = [
      ...todas().slice(2),
      { pregunta: impacto.CLAVES[0], respuesta: null },
      { pregunta: "color", respuesta: "si" },
      { pregunta: impacto.CLAVES[2], respuesta: "si" },
    ];
    expect(impacto.evaluar(datos, raras).respondidas).toBe(9);
  });

  test("documentos afectados en blanco no cuenta", () => {
    expect(impacto.evaluar({ ...datos, documentos_afectados: "  " }, todas()).faltan).toEqual([
      "documentos afectados (puede ser «Ninguno»)",
    ]);
  });

  test("el riesgo afectado es opcional", () => {
    expect(impacto.evaluar({ ...datos, riesgo_id: null }, todas()).completo).toBe(true);
  });

  test("se edita solo con el cambio pendiente y un expediente que admite cambios", () => {
    const pendiente = { estado: "pendiente" };
    for (const estado of ["pendiente", "aprobado", "aprobado_con_restricciones"]) {
      expect(impacto.motivoNoEditable(pendiente, { estado_liberacion: estado })).toBeNull();
    }
    expect(impacto.motivoNoEditable(pendiente, { estado_liberacion: "rechazado" })).toBe(
      "El expediente se rechazó: sus cambios no se evalúan."
    );
    for (const estado of ["aprobado", "rechazado"]) {
      expect(impacto.motivoNoEditable({ estado }, { estado_liberacion: "pendiente" })).toBe(
        "El cambio ya se decidió: su evaluación de impacto no cambia."
      );
    }
  });

  test("solo pasar a aprobado exige la evaluación", () => {
    expect(impacto.exigeEvaluacion(null, "aprobado")).toBe(true);
    expect(impacto.exigeEvaluacion("pendiente", "aprobado")).toBe(true);
    expect(impacto.exigeEvaluacion("rechazado", "aprobado")).toBe(true);
    expect(impacto.exigeEvaluacion("aprobado", "aprobado")).toBe(false);
    expect(impacto.exigeEvaluacion("pendiente", "rechazado")).toBe(false);
    expect(impacto.exigeEvaluacion(null, "pendiente")).toBe(false);
  });
});
