// Fase 8a-3: reglas de los atrasos y las decisiones sobre las tareas, de las ausencias, de quién
// recibe los avisos y de cómo cuentan las tareas suspendidas y las ausencias en el panel. Las
// horas van en UTC: en Colombia son 5 horas menos (7:30 = 12:30Z y 17:30 = 22:30Z). El
// 2026-12-28 es lunes.
const decisiones = require("../../src/dominio/decisionesTarea");
const ausencias = require("../../src/dominio/ausencias");
const cumplimiento = require("../../src/dominio/cumplimientoOperarios");
const { destinatariosSolicitud } = require("../../src/dominio/asignacionOperarios");
const { tienePermiso } = require("../../src/dominio/permisos");
const { rutaPermitidaAOperario } = require("../../src/dominio/operarios");

const col = (fecha, hora) => {
  const [h, m] = hora.split(":").map(Number);
  return new Date(
    Date.UTC(...fecha.split("-").map((x, i) => Number(x) - (i === 1 ? 1 : 0)), h + 5, m)
  );
};

const HOY = "2026-12-29";
const actividad = { fecha_fin: "2026-12-31", responsable_id: 7 };

describe("atrasos que reporta el operario", () => {
  const bien = {
    causa: "proveedor",
    fecha_fin_propuesta: "2027-01-05",
    justificacion: "El proveedor no entregó los tornillos a tiempo.",
  };

  test("un atraso completo no tiene problemas", () => {
    expect(decisiones.problemasAtraso(bien, { actividad, hoy: HOY })).toEqual([]);
  });

  test("pide causa, justificación de 20 caracteres y una fecha posterior a la actual", () => {
    const problemas = decisiones.problemasAtraso(
      { causa: "x", justificacion: "corta", fecha_fin_propuesta: "2026-12-31" },
      { actividad, hoy: HOY }
    );
    expect(problemas).toHaveLength(3);
    expect(problemas.join(" ")).toMatch(/causa/);
    expect(problemas.join(" ")).toMatch(/20 caracteres/);
    expect(problemas.join(" ")).toMatch(/posterior a la fecha de fin actual/);
  });

  test("la fecha propuesta no puede ser anterior a hoy, aunque la tarea esté vencida", () => {
    const vencida = { fecha_fin: "2026-12-01" };
    expect(
      decisiones.problemasAtraso(
        { ...bien, fecha_fin_propuesta: "2026-12-28" },
        { actividad: vencida, hoy: HOY }
      )
    ).toEqual(["La fecha que propones no puede ser anterior a hoy."]);
    expect(
      decisiones.problemasAtraso(
        { ...bien, fecha_fin_propuesta: HOY },
        { actividad: vencida, hoy: HOY }
      )
    ).toEqual([]);
  });
});

describe("decisiones sobre una tarea", () => {
  const problemas = (accion, datos, conAtraso = false) =>
    decisiones.problemasDecision(accion, { actividad, datos, hoy: HOY, conAtraso });

  test("aplazar pide una fecha posterior a la actual y desde hoy", () => {
    expect(problemas("aplazar", { fecha_fin: "2027-01-04" })).toEqual([]);
    expect(problemas("aplazar", {})).toEqual(["Pon la nueva fecha de fin."]);
    expect(problemas("aplazar", { fecha_fin: "2026-12-31" })[0]).toMatch(/posterior a la actual/);
    expect(
      decisiones.problemasDecision("aplazar", {
        actividad: { fecha_fin: "2026-12-01" },
        datos: { fecha_fin: "2026-12-20" },
        hoy: HOY,
      })
    ).toEqual(["La nueva fecha de fin no puede ser anterior a hoy."]);
  });

  test("reasignar pide a otra persona y una fecha de fin desde hoy", () => {
    expect(problemas("reasignar", { responsable_id: 8 })).toEqual([]);
    expect(problemas("reasignar", {})).toEqual(["Elige a quién se reasigna la tarea."]);
    expect(problemas("reasignar", { responsable_id: 7 })[0]).toMatch(/ya es suya/);
    expect(
      decisiones.problemasDecision("reasignar", {
        actividad: { fecha_fin: "2026-12-01", responsable_id: 7 },
        datos: { responsable_id: 8 },
        hoy: HOY,
      })
    ).toEqual(["Pon una fecha de fin desde hoy."]);
  });

  test("suspender pide el regreso después de hoy, el motivo y un fin igual o posterior", () => {
    expect(
      problemas("suspender", { suspendida_hasta: "2026-12-31", respuesta: "Sin material" })
    ).toEqual([]);
    expect(problemas("suspender", { suspendida_hasta: HOY, respuesta: "x" })[0]).toMatch(
      /posterior a hoy/
    );
    expect(problemas("suspender", { suspendida_hasta: "2026-12-30" })).toEqual([
      "Escribe el motivo de la suspensión.",
    ]);
    expect(
      problemas("suspender", { suspendida_hasta: "2027-01-10", respuesta: "Sin material" })[0]
    ).toMatch(/igual o posterior a la fecha en que se retoma/);
    expect(
      problemas("suspender", {
        suspendida_hasta: "2027-01-10",
        fecha_fin: "2027-01-12",
        respuesta: "Sin material",
      })
    ).toEqual([]);
  });

  test("rechazar solo con un atraso reportado, y con la respuesta", () => {
    expect(problemas("rechazar", { respuesta: "Hay material" })).toEqual([
      "Elige qué hacer con la tarea.",
    ]);
    expect(problemas("rechazar", { respuesta: "Hay material" }, true)).toEqual([]);
    expect(problemas("rechazar", {}, true)).toEqual(["Escribe la respuesta para el operario."]);
    expect(problemas("reanudar", {}, true)).toEqual(["Elige qué hacer con la tarea."]);
  });

  test("los cambios de cada decisión", () => {
    const ahora = col("2026-12-29", "09:00");
    expect(
      decisiones.cambiosDeDecision("suspender", {
        datos: {
          suspendida_hasta: "2027-01-04",
          respuesta: " Sin material ",
          fecha_fin: "2027-01-06",
        },
        usuarioId: 3,
        ahora,
      })
    ).toEqual({
      fecha_fin: "2027-01-06",
      suspendida_hasta: "2027-01-04",
      suspension_motivo: "Sin material",
      suspendida_por: 3,
      suspendida_en: ahora,
    });
    expect(
      decisiones.cambiosDeDecision("reasignar", { datos: { responsable_id: "9" }, usuarioId: 3 })
    ).toEqual({ responsable_id: 9 });
    expect(
      decisiones.cambiosDeDecision("rechazar", {
        datos: { fecha_fin: "2027-01-06", respuesta: "No" },
        usuarioId: 3,
      })
    ).toEqual({});
    expect(decisiones.cambiosDeDecision("reanudar", { datos: {}, usuarioId: 3 })).toEqual({
      suspendida_hasta: null,
    });
  });

  test("suspendida mientras hoy sea anterior a la fecha de regreso", () => {
    expect(decisiones.estaSuspendida({ suspendida_hasta: "2026-12-30" }, HOY)).toBe(true);
    expect(decisiones.estaSuspendida({ suspendida_hasta: HOY }, HOY)).toBe(false);
    expect(decisiones.estaSuspendida({ suspendida_hasta: null }, HOY)).toBe(false);
  });
});

describe("ausencias", () => {
  const ahora = col("2026-12-29", "10:00");
  const bien = {
    tipo: "cita_medica",
    desde: col("2026-12-30", "07:30"),
    hasta: col("2026-12-30", "17:30"),
    justificacion: "Cita con el especialista",
  };

  test("una solicitud completa no tiene problemas", () => {
    expect(ausencias.problemasAusencia(bien, { ahora })).toEqual([]);
  });

  test("pide tipo, fin posterior al inicio y justificación", () => {
    const problemas = ausencias.problemasAusencia(
      { tipo: "x", desde: bien.hasta, hasta: bien.desde, justificacion: "corta" },
      { ahora }
    );
    expect(problemas).toHaveLength(3);
  });

  test("desde el celular, hasta 7 días atrás; Talento Humano registra lo anterior", () => {
    const vieja = { ...bien, desde: col("2026-12-15", "07:30"), hasta: col("2026-12-15", "17:30") };
    expect(ausencias.problemasAusencia(vieja, { ahora })[0]).toMatch(/7 días atrás/);
    expect(ausencias.problemasAusencia(vieja, { ahora, origen: "registro" })).toEqual([]);
  });

  test("el soporte lo ven el operario, Talento Humano y SST", () => {
    const ausencia = { usuario_id: 5 };
    const ver = (usuario) => ausencias.puedeVerSoporte({ activo: 1, ...usuario }, ausencia);
    expect(ver({ id: 5, cargo: "Operario de Planta" })).toBe(true);
    expect(ver({ id: 6, cargo: "Coordinador de Talento Humano" })).toBe(true);
    expect(ver({ id: 7, cargo: "Jefe Sistema Integrado De Gestion" })).toBe(true);
    expect(ver({ id: 8, cargo: "Director de Operaciones y Producción" })).toBe(false);
    expect(ver({ id: 9, cargo: "Gerente General" })).toBe(false);
    expect(
      ausencias.puedeVerSoporte(
        { id: 6, cargo: "Coordinador de Talento Humano", activo: 0 },
        ausencia
      )
    ).toBe(false);
  });

  test("la vigente y la que afecta una tarea", () => {
    const lista = [
      { estado: "aprobada", desde: col("2026-12-29", "07:30"), hasta: col("2026-12-29", "17:30") },
      {
        estado: "solicitada",
        desde: col("2026-12-30", "07:30"),
        hasta: col("2026-12-30", "17:30"),
      },
    ];
    expect(ausencias.vigente(lista, ahora)).toBe(lista[0]);
    expect(ausencias.vigente(lista, col("2026-12-30", "10:00"))).toBeNull();
    expect(ausencias.intervalosAprobados(lista)).toHaveLength(1);
    expect(ausencias.afectaTarea(lista[0], { fecha_fin: "2026-12-31" }, { ahora })).toBe(true);
    expect(ausencias.afectaTarea(lista[0], { fecha_fin: "2026-12-28" }, { ahora })).toBe(false);
    expect(ausencias.afectaTarea(lista[1], { fecha_fin: "2026-12-31" }, { ahora })).toBe(false);
  });
});

describe("panel: tareas suspendidas y ausencias", () => {
  const ahora = col("2026-12-29", "09:00");
  const pendiente = {
    id: 1,
    estado_operario: "pendiente",
    tiempo_estimado_min: 480,
    minutos_trabajados: 0,
    fecha_fin: "2026-12-29",
  };
  const suspendida = { ...pendiente, id: 2, estado_operario: "suspendida", suspendida: true };

  test("una suspendida no ocupa al operario ni va en riesgo", () => {
    expect(cumplimiento.enRiesgo(suspendida, { ahora })).toBe(false);
    expect(cumplimiento.enRiesgo(pendiente, { ahora })).toBe(true);
    expect(cumplimiento.ocupadoHasta([suspendida], { ahora }).minutos_restantes).toBe(0);
    expect(cumplimiento.cargaSieteDias([suspendida], { ahora }).minutos).toBe(0);
    expect(cumplimiento.disponibilidad([suspendida], { ahora }).clave).toBe("sin_tareas");
    expect(cumplimiento.ocupadoHasta([pendiente, suspendida], { ahora }).minutos_restantes).toBe(
      480
    );
  });

  test("una ausencia aprobada descuenta la capacidad y deja al operario ausente", () => {
    const ausencia = [{ desde: col("2026-12-29", "07:30"), hasta: col("2026-12-29", "17:30") }];
    const sin = cumplimiento.cargaSieteDias([pendiente], { ahora });
    const con = cumplimiento.cargaSieteDias([pendiente], { ahora, ausencias: ausencia });
    expect(sin.capacidad - con.capacidad).toBe(7 * 60 + 30 - 90 + 30);
    expect(cumplimiento.disponibilidad([pendiente], { ahora, ausente: true }).clave).toBe(
      "ausente"
    );
    // Con la ausencia de hoy, lo que falta pasa a mañana.
    const hasta = cumplimiento.ocupadoHasta([pendiente], { ahora, ausencias: ausencia }).hasta;
    expect(hasta.toISOString()).toBe(col("2026-12-30", "17:30").toISOString());
  });
});

describe("a quién avisa una solicitud", () => {
  const usuarios = [
    { id: 1, cargo: "Director de Operaciones y Producción", activo: 1 },
    { id: 2, cargo: "Jefe Produccion de Equipos", activo: 1 },
    { id: 3, cargo: "Jefe de Produccion e Instalaciones", activo: 1 },
    { id: 4, cargo: "Jefe de Soporte Tecnico y mantenimiento", activo: 1 },
    { id: 5, cargo: "Coordinador de Talento Humano", activo: 1 },
    { id: 6, cargo: "Jefe Sistema Integrado De Gestion", activo: 1 },
    { id: 7, cargo: "Gestor Comercial", activo: 1 },
    { id: 8, cargo: "Jefe Produccion de Equipos", activo: 0 },
  ];

  test("a los 4 supervisores activos y a los responsables de la etapa, sin repetir", () => {
    expect(
      destinatariosSolicitud({ usuarios, responsablesEtapa: [7, 1], excluir: 9 }).sort()
    ).toEqual([1, 2, 3, 4, 7]);
  });

  test("la no disponibilidad, también a Talento Humano y SST; nunca a quien la pidió", () => {
    expect(
      destinatariosSolicitud({
        usuarios,
        cargosExtra: [ausencias.CARGO_TALENTO_HUMANO, ausencias.CARGO_SST],
        excluir: 2,
      }).sort()
    ).toEqual([1, 3, 4, 5, 6]);
  });
});

describe("permisos y rutas de la 8a-3", () => {
  test("gestionar_ausencias: supervisores, Talento Humano y SST", () => {
    const con = (cargo) =>
      tienePermiso({ cargo, activo: 1, rol: "usuario" }, "gestionar_ausencias");
    expect(con("Director de Operaciones y Producción")).toBe(true);
    expect(con("Jefe de Soporte Tecnico y mantenimiento")).toBe(true);
    expect(con("Coordinador de Talento Humano")).toBe(true);
    expect(con("Jefe Sistema Integrado De Gestion")).toBe(true);
    expect(con("Gestor Comercial")).toBe(false);
    expect(con("Operario de Planta")).toBe(false);
  });

  test("el operario usa sus ausencias; no las de los demás ni las decisiones", () => {
    expect(rutaPermitidaAOperario("POST", "/produccion/mis-ausencias")).toBe(true);
    expect(rutaPermitidaAOperario("POST", "/produccion/mis-ausencias/3/soporte")).toBe(true);
    expect(rutaPermitidaAOperario("POST", "/produccion/mis-tareas/3/atrasos")).toBe(true);
    expect(rutaPermitidaAOperario("GET", "/produccion/ausencias")).toBe(false);
    expect(rutaPermitidaAOperario("POST", "/produccion/atrasos/3/decision")).toBe(false);
    expect(rutaPermitidaAOperario("POST", "/produccion/actividades/3/decision")).toBe(false);
  });
});
