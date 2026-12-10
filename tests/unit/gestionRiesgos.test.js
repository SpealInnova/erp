const gestion = require("../../src/dominio/gestionRiesgos");
const {
  ErrorCriterioInvalido,
  ErrorPreliberacionIncompleta,
} = require("../../src/dominio/erroresGestionRiesgos");

const planCompleto = () => ({
  uso_previsto: "Oxígeno medicinal",
  mal_uso_previsible: "Sin mantenimiento",
  responsable_id: 7,
  fecha_elaboracion: "2026-11-01",
  equipo_participante: "Diseño y Calidad",
  etapas_cubiertas: "diseno,uso",
  metodo_analisis: "matriz",
  criterios_aceptabilidad: "Nivel < 10",
  criterio_residual_global: "Todos aceptables",
  fuentes_posproduccion: "Reportes de servicio",
  registros_requeridos: "Matriz",
  aprobado_en: "2026-11-02",
});
const riesgo = (extra = {}) => ({
  peligro: "Sobrepresión",
  situacion_peligrosa: "Tanque sobre 10 bar",
  severidad: "4",
  probabilidad: "2",
  control: "Válvula",
  verificacion_control: "Prueba de disparo",
  aceptable: "si",
  ...extra,
});
const marcados = () => [
  { criterio: "caracteristicas_seguridad", cumple: "si", evidencia: "Acta 1" },
  { criterio: "riesgos_por_controles", cumple: "si", evidencia: "Acta 2" },
  { criterio: "residual_global", cumple: "si", evidencia: "Acta 3" },
  { criterio: "beneficio_riesgo", cumple: "no_aplica", evidencia: null },
  { criterio: "archivo_completo", cumple: "si", evidencia: "Carpeta" },
];
const porClave = (evaluacion, clave) => evaluacion.criterios.find((c) => c.clave === clave);

test("el FO-ID-010 tiene 13 criterios: 8 los calcula el ERP y 5 se marcan a mano", () => {
  expect(gestion.CRITERIOS).toHaveLength(13);
  expect(gestion.MANUALES).toEqual([
    "caracteristicas_seguridad",
    "riesgos_por_controles",
    "residual_global",
    "beneficio_riesgo",
    "archivo_completo",
  ]);
});

test("todo completo: 13 de 13 y se puede marcar como aprobada", () => {
  const e = gestion.evaluarGestion({
    plan: planCompleto(),
    riesgos: [riesgo()],
    marcados: marcados(),
  });
  expect(e).toMatchObject({ cumplidos: 13, total: 13, riesgos_no_aceptables: 0 });
  expect(e.plan_faltantes).toEqual([]);
  expect(() => gestion.exigirResultadoPosible("aprobada", e)).not.toThrow();
});

test("sin plan ni riesgos: los calculados dicen por qué no se cumplen", () => {
  const e = gestion.evaluarGestion({});
  expect(e.cumplidos).toBe(0);
  expect(porClave(e, "plan_aprobado").porque).toBe("Falta registrar el plan (FO-ID-009)");
  expect(porClave(e, "peligros").porque).toBe("No hay riesgos registrados");
  expect(porClave(e, "caracteristicas_seguridad")).toMatchObject({
    calculado: false,
    ok: false,
    porque: "Sin marcar",
  });
  expect(e.plan_faltantes).toHaveLength(11);
});

test("cada dato de los riesgos alimenta su criterio", () => {
  const riesgos = [riesgo(), riesgo({ verificacion_control: "", aceptable: null, control: "" })];
  const e = gestion.evaluarGestion({ plan: planCompleto(), riesgos, marcados: marcados() });
  expect(porClave(e, "controles").porque).toBe("Falta el control en 1 de 2 riesgos");
  expect(porClave(e, "eficacia_controles").porque).toBe(
    "Falta la verificación del control en 1 de 2 riesgos"
  );
  expect(porClave(e, "residual_individual").porque).toBe("Falta si es aceptable en 1 de 2 riesgos");
  expect(porClave(e, "peligros").ok).toBe(true);
});

test("plan sin aprobar o sin uso previsto o posproducción", () => {
  const plan = {
    ...planCompleto(),
    aprobado_en: null,
    mal_uso_previsible: "",
    fuentes_posproduccion: null,
  };
  const e = gestion.evaluarGestion({ plan, riesgos: [riesgo()], marcados: marcados() });
  expect(porClave(e, "plan_aprobado").porque).toBe("El plan no está aprobado");
  expect(porClave(e, "uso_previsto").porque).toBe("Falta en el plan el mal uso previsible");
  expect(porClave(e, "seguimiento_posproduccion").ok).toBe(false);
  expect(e.plan_faltantes).toEqual([
    "Mal uso razonablemente previsible",
    "Fuentes de información posproducción",
  ]);
});

test("el método 'otro' pide escribir cuál", () => {
  const plan = { ...planCompleto(), metodo_analisis: "otro", metodo_otro: "" };
  expect(gestion.faltantesDelPlan(plan)).toEqual(["Cuál otro método de análisis"]);
  expect(gestion.faltantesDelPlan({ ...plan, metodo_otro: "FMECA" })).toEqual([]);
});

test("un criterio manual: 'sí' pide evidencia, 'no' no cumple, 'no aplica' solo donde se admite", () => {
  const conMarcas = (cambio) =>
    gestion.evaluarGestion({
      plan: planCompleto(),
      riesgos: [riesgo()],
      marcados: marcados().map((m) => (m.criterio === cambio.criterio ? { ...m, ...cambio } : m)),
    });
  expect(
    porClave(conMarcas({ criterio: "residual_global", evidencia: " " }), "residual_global").porque
  ).toBe("Falta la evidencia");
  expect(
    porClave(conMarcas({ criterio: "residual_global", cumple: "no" }), "residual_global").porque
  ).toBe("No cumple");
  // "no aplica" en un criterio que no lo admite no cuenta
  expect(
    porClave(conMarcas({ criterio: "residual_global", cumple: "no_aplica" }), "residual_global").ok
  ).toBe(false);
  expect(() => gestion.exigirCriterioManual("residual_global", "no_aplica")).toThrow(
    ErrorCriterioInvalido
  );
  expect(() => gestion.exigirCriterioManual("beneficio_riesgo", "no_aplica")).not.toThrow();
  expect(() => gestion.exigirCriterioManual("plan_aprobado", "si")).toThrow(/lo calcula el ERP/);
  expect(() => gestion.exigirCriterioManual("inventado", "si")).toThrow(ErrorCriterioInvalido);
});

test("'aprobada' exige los 13 criterios y todos los riesgos aceptables; los demás resultados no", () => {
  const e = gestion.evaluarGestion({
    plan: planCompleto(),
    riesgos: [riesgo(), riesgo({ aceptable: "no" })],
    marcados: marcados(),
  });
  expect(e.cumplidos).toBe(13); // "Aceptable: No" es un dato completo
  expect(e.riesgos_no_aceptables).toBe(1);
  expect(() => gestion.exigirResultadoPosible("aprobada", e)).toThrow(ErrorPreliberacionIncompleta);
  expect(gestion.faltaParaAprobar(e)).toEqual(["1 riesgo no aceptable"]);
  ["aprobada_con_restricciones", "no_aprobada", "requiere_acciones", null].forEach((resultado) => {
    expect(() => gestion.exigirResultadoPosible(resultado, e)).not.toThrow();
  });
});

test("las etapas se guardan separadas por comas", () => {
  expect(gestion.etapasDe("diseno, uso,")).toEqual(["diseno", "uso"]);
  expect(gestion.etapasDe(null)).toEqual([]);
  expect(gestion.textoEtapas(["diseno", "uso"])).toBe("diseno,uso");
});
