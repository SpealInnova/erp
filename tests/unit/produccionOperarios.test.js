const { puedeAsignarOperario, enlaceActividad } = require("../../src/dominio/asignacionOperarios");
const {
  horaAceptada,
  minutosTrabajados,
  minutosEnIntervalo,
  inicioDiaColombia,
  inicioSemanaColombia,
  textoMinutos,
  MAX_DIAS_SIN_CONEXION,
} = require("../../src/dominio/tiempoTrabajado");
const {
  TIPOS_NOVEDAD,
  cargosAvisados,
  destinatariosNovedad,
} = require("../../src/dominio/novedadesActividad");
const { estadoOperario } = require("../../src/servicios/produccionOperario");

// Fase 8a: reglas de las tareas de producción de los operarios.
describe("quién asigna a un operario", () => {
  const director = { cargo: "Director de Operaciones y Producción", rol: "tester", activo: 1 };
  const calidad = { cargo: "Jefe Sistema Integrado De Gestion", rol: "tester", activo: 1 };
  const gerente = { cargo: "Gerente General", rol: "tester", activo: 1 };
  const admin = { cargo: null, rol: "admin", activo: 1 };

  test("el Director de Operaciones en cualquier etapa; admin y Gerente General siempre", () => {
    expect(puedeAsignarOperario(director, { esResponsableDeEtapa: false })).toBe(true);
    expect(puedeAsignarOperario(gerente, { esResponsableDeEtapa: false })).toBe(true);
    expect(puedeAsignarOperario(admin, { esResponsableDeEtapa: false })).toBe(true);
  });

  test("los demás, solo si son responsables de la etapa", () => {
    expect(puedeAsignarOperario(calidad, { esResponsableDeEtapa: false })).toBe(false);
    expect(puedeAsignarOperario(calidad, { esResponsableDeEtapa: true })).toBe(true);
    expect(puedeAsignarOperario(null, { esResponsableDeEtapa: true })).toBe(false);
  });

  test("el aviso lleva al operario a su módulo y a los demás a la ficha", () => {
    const actividad = { id: 7, proyecto_id: 3 };
    expect(enlaceActividad(actividad, { cargo: "Operario de Planta" })).toBe(
      "#/produccion/tarea/7"
    );
    expect(enlaceActividad(actividad, { cargo: "Jefe de Proyectos" })).toBe(
      "#/proyectos/3/actividades/7"
    );
  });
});

describe("tiempo trabajado", () => {
  const ahora = new Date("2026-12-28T15:00:00Z");
  const hace = (minutos) => new Date(ahora.getTime() - minutos * 60000);

  test("suma los periodos y el abierto corre hasta ahora", () => {
    const periodos = [
      { inicio: hace(180), fin: hace(150) },
      { inicio: hace(60), fin: null },
    ];
    expect(minutosTrabajados(periodos, ahora)).toBe(90);
    expect(minutosTrabajados([], ahora)).toBe(0);
  });

  test("la hora del celular no puede ser futura, de hace más de 7 días ni anterior al periodo previo", () => {
    expect(horaAceptada(new Date(ahora.getTime() + 3600000), { ahora })).toEqual(ahora);
    expect(horaAceptada(hace(30).toISOString(), { ahora })).toEqual(hace(30));
    const muyVieja = hace((MAX_DIAS_SIN_CONEXION + 1) * 24 * 60);
    expect(horaAceptada(muyVieja, { ahora })).toEqual(hace(MAX_DIAS_SIN_CONEXION * 24 * 60));
    expect(horaAceptada(hace(90), { ahora, desde: hace(45) })).toEqual(hace(45));
    expect(horaAceptada(undefined, { ahora })).toEqual(ahora);
    expect(horaAceptada("no es fecha", { ahora })).toEqual(ahora);
  });

  test("las horas de hoy recortan los periodos que empezaron antes", () => {
    const periodos = [{ inicio: hace(120), fin: hace(30) }];
    expect(minutosEnIntervalo(periodos, hace(60), ahora)).toBe(30);
    expect(minutosEnIntervalo(periodos, hace(10), ahora)).toBe(0);
  });

  test("el día y la semana empiezan a la medianoche de Colombia (lunes)", () => {
    // 2026-12-28 es lunes; a las 03:00 UTC en Colombia todavía es domingo 27.
    expect(inicioDiaColombia(ahora).toISOString()).toBe("2026-12-28T05:00:00.000Z");
    expect(inicioDiaColombia(new Date("2026-12-28T03:00:00Z")).toISOString()).toBe(
      "2026-12-27T05:00:00.000Z"
    );
    expect(inicioSemanaColombia(ahora).toISOString()).toBe("2026-12-28T05:00:00.000Z");
    expect(inicioSemanaColombia(new Date("2026-12-28T03:00:00Z")).toISOString()).toBe(
      "2026-12-21T05:00:00.000Z"
    );
  });

  test("texto de los minutos", () => {
    expect(textoMinutos(0)).toBe("0 min");
    expect(textoMinutos(45)).toBe("45 min");
    expect(textoMinutos(125)).toBe("2 h 05 min");
  });
});

describe("novedades", () => {
  test("Calidad se entera del material no conforme y de seguridad", () => {
    // Desde la 8a-2, a los 4 supervisores de producción.
    expect(cargosAvisados("falta_material")).toEqual([
      "Director de Operaciones y Producción",
      "Jefe Produccion de Equipos",
      "Jefe de Produccion e Instalaciones",
      "Jefe de Soporte Tecnico y mantenimiento",
    ]);
    expect(cargosAvisados("falta_material")).not.toContain("Jefe Sistema Integrado De Gestion");
    expect(cargosAvisados("material_no_conforme")).toContain("Jefe Sistema Integrado De Gestion");
    expect(cargosAvisados("seguridad")).toContain("Jefe Sistema Integrado De Gestion");
    expect(Object.keys(TIPOS_NOVEDAD)).toHaveLength(6);
  });

  test("destinatarios sin repetir y sin quien la reporta", () => {
    const usuarios = [
      { id: 1, cargo: "Director de Operaciones y Producción", activo: 1 },
      { id: 2, cargo: "Jefe Sistema Integrado De Gestion", activo: 1 },
      { id: 3, cargo: "Gestor Comercial", activo: 1 },
      { id: 4, cargo: "director de operaciones y producción", activo: 1 },
      { id: 6, cargo: "Jefe de Soporte Tecnico y mantenimiento", activo: 1 },
      { id: 7, cargo: "Jefe Produccion de Equipos", activo: 0 },
    ];
    expect(
      destinatariosNovedad({
        tipo: "herramienta",
        usuarios,
        responsablesEtapa: [1, 5, 9],
        reportadaPor: 9,
      }).sort()
    ).toEqual([1, 4, 5, 6]);
    expect(
      destinatariosNovedad({ tipo: "seguridad", usuarios, responsablesEtapa: [], reportadaPor: 9 })
    ).toEqual(expect.arrayContaining([1, 2, 4]));
  });
});

describe("estado que ve el operario", () => {
  test("en pausa es en curso sin periodo abierto", () => {
    expect(estadoOperario({ estado: "pendiente" })).toBe("pendiente");
    expect(estadoOperario({ estado: "en_curso", trabajando_desde: new Date() })).toBe("en_curso");
    expect(estadoOperario({ estado: "en_curso", trabajando_desde: null })).toBe("en_pausa");
    expect(estadoOperario({ estado: "por_aprobar" })).toBe("por_aprobar");
    expect(estadoOperario({ estado: "completada" })).toBe("finalizada");
  });
});
