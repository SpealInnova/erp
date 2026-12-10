const {
  evaluarExpediente,
  resumirFaltantes,
  EFECTOS_AL_COMPLETAR,
} = require("../../src/dominio/liberacionExpediente");

const expediente = {
  id: 1,
  estado_liberacion: "pendiente",
  modelo: "PSA-250",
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
      severidad: "4",
      probabilidad: "3",
      control: "Válvula",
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
    },
  ],
  validaciones: [
    {
      id: 60,
      expediente_id: 1,
      metodo: "fat",
      condicion_prueba: "Nominal",
      resultado: "conforme",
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
});
const faltante = (r, paso, campo) => r.faltantes.find((f) => f.paso === paso && f.campo === campo);

describe("evaluarExpediente (qué falta para liberar)", () => {
  // Fase 3a: el expediente es del modelo; el serial va en el registro de equipos.
  test("un expediente sin nada: falta cada punto y el modelo", () => {
    const r = evaluarExpediente({ ...expediente, modelo: " " }, vacias());
    expect(r.pasos_listos).toBe(1); // sin cambios por decidir ya cuenta como listo
    expect(r.pasos_total).toBe(9);
    expect(r.faltan).toEqual([
      "Requisitos de entrada",
      "Salidas de diseño",
      "Revisión de diseño",
      "Evaluar riesgos",
      "Verificaciones",
      "Validación conforme",
      "Transferencia a producción",
      "Modelo",
    ]);
    expect(r.faltantes).toHaveLength(8);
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
    expect(r.pasos_listos).toBe(9);
    expect(r.riesgos_altos).toBe(1); // 4 × 3 = 12
  });

  test.each([
    ["requisitos", ["fuente", "criterio_aceptacion", "evidencia", "cumple"]],
    ["salidas", ["codigo_version", "fecha"]],
    ["revisiones", ["fecha", "hallazgos", "acciones"]],
    ["riesgos", ["severidad", "probabilidad", "control"]],
    ["verificaciones", ["metodo", "criterio", "evidencia"]],
    ["validaciones", ["metodo", "condicion_prueba"]],
    ["transferencias", ["area", "fecha", "cumple"]],
  ])("%s: cada dato vacío falta y señala su registro", (paso, campos) => {
    campos.forEach((campo) => {
      const listas = completas();
      listas[paso][0][campo] = campo === "fecha" ? null : "  ";
      const r = evaluarExpediente(expediente, listas);
      expect(r.faltantes).toHaveLength(1);
      expect(r.faltantes[0]).toMatchObject({ paso, campo, registros: [listas[paso][0].id] });
      expect(r.pasos.find((p) => p.clave === paso).ok).toBe(false);
      expect(r.pasos_listos).toBe(8);
    });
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
    expect(evaluarExpediente(expediente, listas).faltantes).toEqual([]);
  });

  test("no mezcla los registros de otro expediente", () => {
    const r = evaluarExpediente({ ...expediente, id: 2 }, completas());
    expect(r.faltan).toContain("Requisitos de entrada");
    expect(r.riesgos_altos).toBe(0);
  });

  test("ya decidido no exige nada, pero conserva sus pasos", () => {
    ["aprobado", "aprobado_con_restricciones", "rechazado"].forEach((estado_liberacion) => {
      const r = evaluarExpediente({ ...expediente, estado_liberacion }, vacias());
      expect(r.faltantes).toEqual([]);
      expect(r.pasos).toHaveLength(9);
    });
  });
});

test("resumirFaltantes cuenta los datos de cada paso", () => {
  const r = evaluarExpediente({ ...expediente, modelo: "" }, { ...completas(), riesgos: [] });
  expect(resumirFaltantes(r.faltantes)).toBe("Riesgos de diseño (1), Datos del modelo (1)");
});

test("los efectos al completar traen paso, campo y texto", () => {
  const de = (paso, campo) =>
    EFECTOS_AL_COMPLETAR.find((e) => e.paso === paso && e.campo === campo)?.texto;
  expect(de("equipo", "modelo")).toContain("sin rediseñarlo");
  expect(de("equipo", "numero_serie")).toBeUndefined();
  expect(de("requisitos", "criterio_aceptacion")).toContain("verificación");
  expect(de("validaciones", "metodo")).toBeUndefined(); // no pasa nada automático
});
