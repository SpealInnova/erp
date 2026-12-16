const {
  evaluarExpediente,
  incumplimientosCriticos,
  resumirFaltantes,
  EFECTOS_AL_COMPLETAR,
} = require("../../src/dominio/liberacionExpediente");
const { CLAVES_PRUEBAS } = require("../../src/dominio/moduloLogico");

const expediente = {
  id: 1,
  estado_liberacion: "pendiente",
  modelo: "PSA-250",
  codigo_diseno: "SP-PSA-250", // Fase 7b: identificación del diseño
  resultado_preliberacion: "aprobada", // Fase 6a: resultado de la lista FO-ID-010
  // Fase 6d: planificación (FO-ID-001)
  responsable_planificacion_id: 5,
  fecha_inicio_documentacion: "2026-11-01",
  motivo_documentacion: "Expediente técnico",
  etapas_aplicables: "Todas",
  recursos_requeridos: "Personal técnico",
  criterios_aceptacion_generales: "Pureza, presión y caudal",
};
const sinPlanificacion = {
  responsable_planificacion_id: null,
  fecha_inicio_documentacion: null,
  motivo_documentacion: null,
  etapas_aplicables: "",
  recursos_requeridos: " ",
  criterios_aceptacion_generales: null,
};
const vacias = () => ({
  requisitos: [],
  salidas: [],
  revisiones: [],
  riesgos: [],
  verificaciones: [],
  validaciones: [],
  cambios: [],
  transferencias: [],
  planes: [],
  criterios: [],
  modulos: [],
});
// Todo registrado y conforme: se puede aprobar.
const completas = () => ({
  requisitos: [
    {
      id: 10,
      expediente_id: 1,
      requisito: "Presión de salida",
      fuente: "cliente",
      criterio_aceptacion: "60 psi",
      evidencia: "Registro 1",
      cumple: "si",
    },
  ],
  salidas: [
    {
      id: 20,
      expediente_id: 1,
      codigo_version: "P-01 v1",
      fecha: "2026-11-01",
      estado: "Aprobada",
    },
  ],
  revisiones: [
    {
      id: 30,
      expediente_id: 1,
      fecha: "2026-11-02",
      hallazgos: "Ninguno",
      acciones: "Ninguna",
      cierre: "si",
    },
  ],
  riesgos: [
    {
      id: 40,
      expediente_id: 1,
      peligro: "Sobrepresión",
      situacion_peligrosa: "Tanque sobre 10 bar",
      severidad: "4",
      probabilidad: "3",
      control: "Válvula",
      verificacion_control: "Prueba de disparo",
      aceptable: "si",
    },
  ],
  verificaciones: [
    {
      id: 50,
      expediente_id: 1,
      requisito_id: 10,
      requisito_verificado: "Presión de salida",
      metodo: "ensayo",
      criterio: "60 psi",
      resultado: "Conforme",
      evidencia: "Registro 2",
      responsable_id: 5,
      fecha: "2026-11-05",
    },
  ],
  validaciones: [
    {
      id: 60,
      expediente_id: 1,
      metodo: "fat",
      condicion_prueba: "Nominal",
      criterio_aceptacion: "Pureza 93 ± 3 %",
      resultado: "conforme",
      evidencia: "Protocolo 7",
      responsable_id: 5,
      fecha: "2026-11-06",
    },
  ],
  cambios: [],
  transferencias: [
    {
      id: 70,
      expediente_id: 1,
      area: "produccion",
      fecha: "2026-11-03",
      cumple: "si",
    },
  ],
  // Fase 6a: plan FO-ID-009 aprobado y los 5 criterios manuales del FO-ID-010.
  planes: [
    {
      id: 90,
      expediente_id: 1,
      uso_previsto: "Oxígeno medicinal",
      mal_uso_previsible: "Sin mantenimiento",
      fuentes_posproduccion: "Reportes de servicio",
      aprobado_en: "2026-11-04",
    },
  ],
  criterios: [
    ["caracteristicas_seguridad", "si"],
    ["riesgos_por_controles", "si"],
    ["residual_global", "si"],
    ["beneficio_riesgo", "no_aplica"],
    ["archivo_completo", "si"],
  ].map(([criterio, cumple], i) => ({
    id: 100 + i,
    expediente_id: 1,
    criterio,
    cumple,
    evidencia: cumple === "si" ? "Acta" : null,
  })),
  // Fase 6d: el equipo no lleva módulo lógico.
  modulos: [{ id: 110, expediente_id: 1, aplica: "no" }],
});
const faltante = (r, paso, campo) => r.faltantes.find((f) => f.paso === paso && f.campo === campo);

describe("evaluarExpediente (qué falta para liberar)", () => {
  // Fase 3a: el expediente es del modelo; el serial va en el registro de equipos.
  test("un expediente sin nada: falta cada punto y el modelo", () => {
    const r = evaluarExpediente(
      {
        ...expediente,
        ...sinPlanificacion,
        modelo: " ",
        codigo_diseno: null,
        resultado_preliberacion: null,
      },
      vacias()
    );
    expect(r.pasos_listos).toBe(1); // sin cambios por decidir ya cuenta como listo
    expect(r.pasos_total).toBe(12);
    expect(r.faltan).toEqual([
      "Planificación",
      "Requisitos de entrada",
      "Salidas de diseño",
      "Revisión de diseño",
      "Evaluar riesgos",
      "Gestión de riesgos (0/13)",
      "Verificaciones",
      "Validación conforme",
      "Módulo lógico",
      "Transferencia a producción",
      "Código del diseño y Modelo",
    ]);
    // 7 puntos, el modelo, 3 de la gestión de riesgos (plan, criterios y resultado), los 6
    // datos de la planificación, si lleva módulo lógico (Fase 6d) y el código del diseño (7b)
    expect(r.faltantes).toHaveLength(19);
    expect(r.faltantes.some((f) => f.campo === "numero_serie")).toBe(false);
    r.faltantes.forEach((f) => {
      expect(f.efecto).not.toBe("");
      expect(f.afecta.length).toBeGreaterThan(0);
    });
  });

  test("todo completo y conforme queda listo para aprobar", () => {
    const r = evaluarExpediente(expediente, completas());
    expect(r.faltantes).toEqual([]);
    expect(r.faltan).toEqual([]);
    expect(r.pasos_listos).toBe(12);
    expect(r.riesgos_altos).toBe(1); // 4 × 3 = 12
  });

  test.each([
    ["requisitos", ["fuente", "criterio_aceptacion", "evidencia", "cumple"]],
    ["salidas", ["codigo_version", "fecha"]],
    ["revisiones", ["fecha", "hallazgos", "acciones"]],
    ["verificaciones", ["metodo", "criterio", "evidencia", "responsable_id", "fecha"]],
    [
      "validaciones",
      ["metodo", "condicion_prueba", "criterio_aceptacion", "evidencia", "responsable_id", "fecha"],
    ],
    ["transferencias", ["area", "fecha", "cumple"]],
  ])("%s: cada dato vacío falta y señala su registro", (paso, campos) => {
    campos.forEach((campo) => {
      const listas = completas();
      listas[paso][0][campo] = campo === "fecha" ? null : "  ";
      const r = evaluarExpediente(expediente, listas);
      expect(r.faltantes).toHaveLength(1);
      expect(r.faltantes[0]).toMatchObject({ paso, campo, registros: [listas[paso][0].id] });
      expect(r.pasos.find((p) => p.clave === paso).ok).toBe(false);
      expect(r.pasos_listos).toBe(11);
    });
  });

  // Los datos de cada riesgo también son criterios del FO-ID-010 (Fase 6a): falta el dato y la
  // lista pre-liberación queda sin cumplir.
  test.each(["severidad", "probabilidad", "control", "verificacion_control", "aceptable"])(
    "riesgos: %s vacío falta en el riesgo y en la lista pre-liberación",
    (campo) => {
      const listas = completas();
      listas.riesgos[0][campo] = "  ";
      const r = evaluarExpediente(expediente, listas);
      expect(r.faltantes.map((f) => [f.paso, f.campo])).toEqual([
        ["riesgos", campo],
        ["gestion_riesgos", "criterios"],
      ]);
      expect(faltante(r, "riesgos", campo).registros).toEqual([40]);
      expect(r.pasos_listos).toBe(10);
    }
  );

  test("gestión de riesgos: plan sin aprobar, criterio sin evidencia y resultado sin decidir", () => {
    const listas = completas();
    listas.planes[0].aprobado_en = null;
    listas.criterios[0].evidencia = "";
    const r = evaluarExpediente(
      { ...expediente, resultado_preliberacion: "requiere_acciones" },
      listas
    );
    expect(r.faltantes.map((f) => f.campo)).toEqual([
      "plan",
      "criterios",
      "resultado_preliberacion",
    ]);
    expect(faltante(r, "gestion_riesgos", "plan").etiqueta).toBe(
      "Aprobar el plan de gestión de riesgos (FO-ID-009)"
    );
    expect(faltante(r, "gestion_riesgos", "criterios").etiqueta).toBe(
      "Lista pre-liberación: 2 de 13 criterios sin cumplir"
    );
    const paso = r.pasos.find((p) => p.clave === "gestion_riesgos");
    expect(paso).toMatchObject({ ok: false, texto: "11 de 13 criterios del FO-ID-010", total: 11 });
  });

  test("gestión de riesgos: el plan y los criterios de otro expediente no cuentan", () => {
    const listas = completas();
    listas.planes[0].expediente_id = 2;
    listas.criterios.forEach((c) => {
      c.expediente_id = 2;
    });
    const r = evaluarExpediente(expediente, listas);
    expect(faltante(r, "gestion_riesgos", "plan").etiqueta).toBe(
      "Registrar el plan de gestión de riesgos (FO-ID-009)"
    );
    expect(faltante(r, "gestion_riesgos", "criterios").etiqueta).toContain("8 de 13");
  });

  test("agrupa por dato, no por registro", () => {
    const listas = completas();
    listas.riesgos.push(
      { id: 41, expediente_id: 1, peligro: "Fuga", severidad: "2", probabilidad: "1", control: "" },
      {
        id: 42,
        expediente_id: 1,
        peligro: "Ruido",
        severidad: "",
        probabilidad: "1",
        control: null,
      }
    );
    const r = evaluarExpediente(expediente, listas);
    expect(faltante(r, "riesgos", "control")).toMatchObject({
      etiqueta: "Control: falta en 2 de 3 riesgos",
      registros: [41, 42],
    });
    expect(faltante(r, "riesgos", "severidad").registros).toEqual([42]);
  });

  test("señala los registros que impiden cada punto", () => {
    const listas = completas();
    listas.salidas[0].estado = "en_revision";
    listas.revisiones[0].cierre = "no";
    listas.verificaciones[0].resultado = "no_conforme";
    listas.validaciones[0].resultado = "pendiente";
    listas.cambios = [{ id: 80, expediente_id: 1, estado: "pendiente" }];
    const r = evaluarExpediente(expediente, listas);
    expect(faltante(r, "salidas", "estado")).toMatchObject({
      etiqueta: "0 de 1 salidas aprobadas",
      registros: [20],
    });
    expect(faltante(r, "revisiones", "cierre").registros).toEqual([30]);
    expect(faltante(r, "verificaciones", "resultado").registros).toEqual([50]);
    expect(faltante(r, "validaciones", "resultado").registros).toEqual([60]);
    expect(faltante(r, "cambios", "estado")).toMatchObject({
      etiqueta: "1 cambio de diseño sin decidir",
      registros: [80],
    });
    expect(r.cambios_pendientes).toBe(1);
  });

  // Fase 3b: la verificación cuenta para el requisito por su id, no por el nombre.
  test("una verificación por revisar (sin requisito) falta y no verifica ningún requisito", () => {
    const listas = completas();
    listas.verificaciones[0].requisito_id = null;
    const r = evaluarExpediente(expediente, listas);
    expect(faltante(r, "verificaciones", "requisito_id").registros).toEqual([50]);
    expect(r.pasos.find((p) => p.clave === "verificaciones").ok).toBe(false);
  });

  test("el mismo nombre no basta: cuenta el requisito elegido", () => {
    const listas = completas();
    listas.requisitos.push({ ...listas.requisitos[0], id: 11, requisito: "Caudal" });
    listas.verificaciones[0].requisito_id = 11;
    const r = evaluarExpediente(expediente, listas);
    const paso = r.pasos.find((p) => p.clave === "verificaciones");
    expect(paso.ok).toBe(false);
    expect(paso.texto).toBe("1 de 2 requisitos verificados conformes");
  });

  test("'Cumple: No' es un dato completo", () => {
    const listas = completas();
    listas.requisitos[0].cumple = "no";
    listas.transferencias[0].cumple = "no";
    listas.riesgos[0].aceptable = "no"; // Fase 6a: también "Aceptable: No"
    expect(evaluarExpediente(expediente, listas).faltantes).toEqual([]);
  });

  test("no mezcla los registros de otro expediente", () => {
    const r = evaluarExpediente({ ...expediente, id: 2 }, completas());
    expect(r.faltan).toContain("Requisitos de entrada");
    expect(r.riesgos_altos).toBe(0);
  });

  // Fase 6d: la planificación (FO-ID-001) va en el expediente.
  test("planificación: cada dato vacío falta, sin registros", () => {
    Object.keys(sinPlanificacion).forEach((campo) => {
      const r = evaluarExpediente({ ...expediente, [campo]: sinPlanificacion[campo] }, completas());
      expect(r.faltantes).toHaveLength(1);
      expect(r.faltantes[0]).toMatchObject({ paso: "planificacion", campo, registros: [] });
      expect(r.pasos.find((p) => p.clave === "planificacion")).toMatchObject({
        ok: false,
        texto: "5 de 6 datos de la planificación",
        total: 5,
      });
    });
  });

  // Fase 6d: el módulo lógico (dominio/moduloLogico.js).
  test("módulo lógico: sin configuración falta decir si aplica", () => {
    const r = evaluarExpediente(expediente, { ...completas(), modulos: [] });
    expect(r.faltantes.map((f) => [f.paso, f.campo])).toEqual([["modulo_logico", "aplica"]]);
    expect(r.pasos.find((p) => p.clave === "modulo_logico")).toMatchObject({
      ok: false,
      texto: "Indicar si el equipo lleva módulo lógico",
      total: 0,
    });
  });

  test("módulo lógico: si aplica, faltan sus datos; completo y conforme queda listo", () => {
    const listas = completas();
    listas.modulos = [{ id: 110, expediente_id: 1, aplica: "si", respaldo: "no" }];
    let r = evaluarExpediente(expediente, listas);
    const campos = r.faltantes.map((f) => f.campo);
    expect(campos).toContain("marca_modelo");
    expect(faltante(r, "modulo_logico", "respaldo").etiqueta).toBe("Respaldo del programa: Sí");
    expect(r.pasos.find((p) => p.clave === "modulo_logico").ok).toBe(false);
    listas.modulos[0] = {
      id: 110,
      expediente_id: 1,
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
      control_acceso: "no",
      prueba_secuencia: "si",
      prueba_registro: "Registro 9",
      resultado: "conforme",
    };
    // Fase 6e: además, las 6 pruebas de funciones y la aprobación del Director.
    r = evaluarExpediente(expediente, listas);
    expect(faltante(r, "modulo_logico", "prueba_ciclo_psa")).toBeTruthy();
    expect(faltante(r, "modulo_logico", "aprobacion").efecto).toMatch(/Director de Operaciones/);
    listas.pruebas_modulo = CLAVES_PRUEBAS.map((funcion, i) => ({
      id: 200 + i,
      expediente_id: 1,
      funcion,
      resultado_obtenido: "Conforme",
      cumple: "si",
    }));
    listas.modulos[0].aprobado_por = 9;
    r = evaluarExpediente(expediente, listas);
    expect(r.faltantes).toEqual([]);
    expect(r.pasos.find((p) => p.clave === "modulo_logico").texto).toBe(
      "Módulo lógico respaldado y probado"
    );
  });

  test("módulo lógico: la configuración de otro expediente no cuenta", () => {
    const listas = completas();
    listas.modulos[0].expediente_id = 2;
    expect(faltante(evaluarExpediente(expediente, listas), "modulo_logico", "aplica")).toBeTruthy();
  });

  test("ya decidido no exige nada, pero conserva sus pasos", () => {
    ["aprobado", "aprobado_con_restricciones", "rechazado"].forEach((estado_liberacion) => {
      const r = evaluarExpediente({ ...expediente, estado_liberacion }, vacias());
      expect(r.faltantes).toEqual([]);
      expect(r.pasos).toHaveLength(12);
    });
  });
});

test("resumirFaltantes cuenta los datos de cada paso", () => {
  const r = evaluarExpediente({ ...expediente, modelo: "" }, { ...completas(), riesgos: [] });
  expect(resumirFaltantes(r.faltantes)).toBe(
    "Riesgos de diseño (1), Gestión de riesgos (1), Datos del modelo (1)"
  );
});

test("los efectos al completar traen paso, campo y texto", () => {
  const de = (paso, campo) =>
    EFECTOS_AL_COMPLETAR.find((e) => e.paso === paso && e.campo === campo)?.texto;
  expect(de("equipo", "modelo")).toContain("sin rediseñarlo");
  expect(de("equipo", "numero_serie")).toBeUndefined();
  expect(de("requisitos", "criterio_aceptacion")).toContain("verificación");
  expect(de("validaciones", "metodo")).toBeUndefined(); // no pasa nada automático
});

// Fase 7b (fila 4.7): incumplimientos críticos, que impiden liberar aun con restricciones.
describe("incumplimientosCriticos", () => {
  const listas = (extra = {}) => ({
    riesgos: [{ id: 1, expediente_id: 1, peligro: "Sobrepresión", aceptable: "si" }],
    validaciones: [{ id: 2, expediente_id: 1, aspecto_validado: "Pureza", resultado: "Conforme" }],
    modulos: [{ id: 3, expediente_id: 1, aplica: "si", resultado: "conforme" }],
    pruebas_modulo: [{ id: 4, expediente_id: 1, funcion: "arranque", cumple: "si" }],
    ...extra,
  });
  const claves = (exp, l) => incumplimientosCriticos(exp, l).map((i) => i.clave);

  test("un expediente sin incumplimientos no tiene ninguno (también lo trae evaluarExpediente)", () => {
    expect(claves(expediente, listas())).toEqual([]);
    expect(evaluarExpediente(expediente, completas()).incumplimientos_criticos).toEqual([]);
  });

  test("riesgo no aceptable, validación no conforme, módulo y pre-liberación no aprobada", () => {
    const l = listas({
      riesgos: [
        { id: 1, expediente_id: 1, peligro: "Sobrepresión", aceptable: "no" },
        { id: 5, expediente_id: 2, peligro: "De otro expediente", aceptable: "no" },
      ],
      validaciones: [
        { id: 2, expediente_id: 1, aspecto_validado: "Pureza", resultado: "no_conforme" },
      ],
      pruebas_modulo: [{ id: 4, expediente_id: 1, funcion: "arranque", cumple: "no" }],
    });
    const r = incumplimientosCriticos({ ...expediente, resultado_preliberacion: "no_aprobada" }, l);
    expect(r.map((i) => i.clave)).toEqual([
      "riesgo_no_aceptable",
      "validacion_no_conforme",
      "modulo_no_conforme",
      "preliberacion_no_aprobada",
    ]);
    expect(r[0].registros).toEqual([1]);
    expect(r[0].etiqueta).toContain("Sobrepresión");
    expect(r[1].etiqueta).toContain("Pureza");
  });

  test("lo que falta no es un incumplimiento: validación pendiente, riesgo sin decidir, módulo que no aplica", () => {
    const l = listas({
      riesgos: [{ id: 1, expediente_id: 1, peligro: "Sobrepresión", aceptable: null }],
      validaciones: [
        { id: 2, expediente_id: 1, aspecto_validado: "Pureza", resultado: "pendiente" },
      ],
      modulos: [{ id: 3, expediente_id: 1, aplica: "no", resultado: "no_conforme" }],
    });
    expect(claves({ ...expediente, resultado_preliberacion: "requiere_acciones" }, l)).toEqual([]);
  });

  test("el módulo lógico que aplica con resultado no conforme también cuenta", () => {
    const l = listas({
      modulos: [{ id: 3, expediente_id: 1, aplica: "si", resultado: "no_conforme" }],
    });
    expect(claves(expediente, l)).toEqual(["modulo_no_conforme"]);
  });
});

test("el código del diseño falta para liberar y el paso muestra código · modelo · Rev. N", () => {
  const sin = evaluarExpediente({ ...expediente, codigo_diseno: "" }, completas());
  expect(faltante(sin, "equipo", "codigo_diseno").etiqueta).toBe("Código del diseño");
  const con = evaluarExpediente({ ...expediente, version_diseno: 2 }, completas());
  expect(con.pasos.find((p) => p.clave === "equipo").texto).toBe("SP-PSA-250 · PSA-250 · Rev. 2");
});
