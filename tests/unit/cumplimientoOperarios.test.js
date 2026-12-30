// Fase 8a-2: jornada laboral, festivos de Colombia, panel de cumplimiento técnico y quién ve el
// panel. Las horas van en UTC: en Colombia son 5 horas menos (7:30 = 12:30Z, 12:00 = 17:00Z,
// 14:00 = 19:00Z y 17:30 = 22:30Z). El 2026-12-28 es lunes.
const jornada = require("../../src/dominio/jornadaLaboral");
const cumplimiento = require("../../src/dominio/cumplimientoOperarios");
const {
  alcanceProduccion,
  fechaFinPermitida,
  idsSupervisores,
  puedeAsignarOperario,
} = require("../../src/dominio/asignacionOperarios");

const col = (fecha, hora) => {
  const [h, m] = hora.split(":").map(Number);
  return new Date(
    Date.UTC(...fecha.split("-").map((x, i) => Number(x) - (i === 1 ? 1 : 0)), h + 5, m)
  );
};

describe("jornada laboral y festivos de Colombia", () => {
  test("festivos de 2026 y 2027 según la lista oficial", () => {
    expect([...jornada.festivosDe(2026)].sort()).toEqual([
      "2026-01-01",
      "2026-01-12",
      "2026-03-23",
      "2026-04-02",
      "2026-04-03",
      "2026-05-01",
      "2026-05-18",
      "2026-06-08",
      "2026-06-15",
      "2026-06-29",
      "2026-07-20",
      "2026-08-07",
      "2026-08-17",
      "2026-10-12",
      "2026-11-02",
      "2026-11-16",
      "2026-12-08",
      "2026-12-25",
    ]);
    expect([...jornada.festivosDe(2027)].sort()).toEqual([
      "2027-01-01",
      "2027-01-11",
      "2027-03-22",
      "2027-03-25",
      "2027-03-26",
      "2027-05-01",
      "2027-05-10",
      "2027-05-31",
      "2027-06-07",
      "2027-07-05",
      "2027-07-20",
      "2027-08-07",
      "2027-08-16",
      "2027-10-18",
      "2027-11-01",
      "2027-11-15",
      "2027-12-08",
      "2027-12-25",
    ]);
  });

  test("días laborables: lunes a viernes sin festivos", () => {
    expect(jornada.esDiaLaboral("2026-12-29")).toBe(true);
    expect(jornada.esDiaLaboral("2027-01-01")).toBe(false); // festivo
    expect(jornada.esDiaLaboral("2027-01-02")).toBe(false); // sábado
    expect(jornada.MINUTOS_DIA).toBe(480);
    expect(jornada.MINUTOS_SEMANA).toBe(2400);
  });

  test("los minutos laborables no cuentan el almuerzo, el fin de semana ni los festivos", () => {
    expect(jornada.minutosLaborables(col("2026-12-29", "11:00"), col("2026-12-29", "15:00"))).toBe(
      120
    );
    // Jueves 10:00 a lunes 17:30, con el 1 de enero festivo y el fin de semana.
    expect(jornada.minutosLaborables(col("2026-12-31", "10:00"), col("2027-01-04", "17:30"))).toBe(
      810
    );
    // Una ausencia de todo el día no deja minutos.
    expect(
      jornada.minutosLaborables(col("2026-12-29", "07:30"), col("2026-12-29", "17:30"), [
        { desde: col("2026-12-29", "00:00"), hasta: col("2026-12-30", "00:00") },
      ])
    ).toBe(0);
  });

  test("ocupado hasta: suma minutos de jornada saltando el almuerzo y los no laborables", () => {
    expect(jornada.sumarMinutosLaborables(col("2026-12-29", "11:30"), 60)).toEqual(
      col("2026-12-29", "14:30")
    );
    expect(jornada.sumarMinutosLaborables(col("2026-12-31", "10:00"), 480)).toEqual(
      col("2027-01-04", "10:00")
    );
    expect(jornada.sumarMinutosLaborables(col("2026-12-29", "10:00"), 0)).toEqual(
      col("2026-12-29", "10:00")
    );
  });

  test("en jornada, en el almuerzo y fuera de horario", () => {
    expect(jornada.enJornada(col("2026-12-29", "10:00"))).toBe(true);
    expect(jornada.enAlmuerzo(col("2026-12-29", "12:30"))).toBe(true);
    expect(jornada.enJornada(col("2026-12-29", "12:30"))).toBe(false);
    // El almuerzo no es "fuera de horario": un periodo abierto al mediodía no es un olvido.
    expect(jornada.fueraDeHorario(col("2026-12-29", "12:30"))).toBe(false);
    expect(jornada.fueraDeHorario(col("2026-12-29", "17:30"))).toBe(true);
    expect(jornada.fueraDeHorario(col("2026-12-29", "07:00"))).toBe(true);
    expect(jornada.fueraDeHorario(col("2027-01-02", "10:00"))).toBe(true);
  });

  test("un periodo que pasa de las 17:30 se reparte entre dentro y fuera de la jornada", () => {
    const periodos = [{ inicio: col("2026-12-29", "17:00"), fin: col("2026-12-29", "19:00") }];
    const ahora = col("2026-12-29", "20:00");
    expect(jornada.minutosDentroDeJornada(periodos, { ahora })).toBe(30);
    expect(jornada.minutosFueraDeJornada(periodos, { ahora })).toBe(90);
  });
});

describe("panel de cumplimiento técnico", () => {
  const tarea = (extra) => ({
    id: 1,
    proyecto_id: 9,
    descripcion: "Ensamblar",
    codigo_pry: "PRY-1",
    nombre_proyecto: "Proyecto",
    estado_operario: "pendiente",
    trabajando_desde: null,
    novedades_detienen: 0,
    tiempo_estimado_min: null,
    minutos_trabajados: 0,
    vencida: false,
    fecha_fin: null,
    ...extra,
  });
  const martes = (hora) => col("2026-12-29", hora);

  test("disponibilidad: el primer caso que se cumpla", () => {
    const enCurso = tarea({ estado_operario: "en_curso", trabajando_desde: martes("08:00") });
    const trabajando = cumplimiento.disponibilidad([enCurso], { ahora: martes("10:00") });
    expect(trabajando).toMatchObject({
      clave: "trabajando",
      fuera_de_jornada: false,
      tarea_actual: { id: 1, codigo_pry: "PRY-1" },
    });
    // Trabajando después de las 17:30: posible hora extra.
    expect(cumplimiento.disponibilidad([enCurso], { ahora: martes("19:00") })).toMatchObject({
      clave: "trabajando",
      fuera_de_jornada: true,
    });
    const pendiente = tarea();
    const clave = (tareas, hora, opciones = {}) =>
      cumplimiento.disponibilidad(tareas, { ahora: martes(hora), ...opciones }).clave;
    expect(clave([enCurso], "10:00", { ausente: true })).toBe("ausente");
    expect(clave([pendiente], "12:30")).toBe("almuerzo");
    expect(clave([pendiente], "19:00")).toBe("fuera_de_jornada");
    expect(clave([tarea({ estado_operario: "en_pausa", novedades_detienen: 1 })], "10:00")).toBe(
      "detenido"
    );
    expect(clave([tarea({ estado_operario: "en_pausa" })], "10:00")).toBe("en_pausa");
    expect(clave([pendiente], "10:00")).toBe("disponible");
    expect(clave([tarea({ estado_operario: "por_aprobar" })], "10:00")).toBe("sin_tareas");
  });

  test("avance por tiempo y tareas en riesgo", () => {
    expect(cumplimiento.avanceTarea(tarea())).toBeNull();
    expect(
      cumplimiento.avanceTarea(tarea({ tiempo_estimado_min: 60, minutos_trabajados: 90 }))
    ).toEqual({ porcentaje: 150, excedido: true });
    const ahora = martes("10:00"); // quedan 330 min de jornada hoy
    const hoy = { fecha_fin: "2026-12-29" };
    expect(cumplimiento.enRiesgo(tarea({ ...hoy, tiempo_estimado_min: 600 }), { ahora })).toBe(
      true
    );
    expect(cumplimiento.enRiesgo(tarea({ ...hoy, tiempo_estimado_min: 300 }), { ahora })).toBe(
      false
    );
    // Una vencida ya no está "en riesgo"; sin estimado no se puede saber.
    expect(
      cumplimiento.enRiesgo(tarea({ ...hoy, tiempo_estimado_min: 600, vencida: true }), { ahora })
    ).toBe(false);
    expect(cumplimiento.enRiesgo(tarea(hoy), { ahora })).toBe(false);
  });

  test("ocupado hasta y carga de 7 días", () => {
    const tareas = [
      tarea({ tiempo_estimado_min: 300 }),
      tarea({ id: 2, tiempo_estimado_min: 300, minutos_trabajados: 60 }),
      tarea({ id: 3 }),
    ];
    const ocupado = cumplimiento.ocupadoHasta(tareas, { ahora: martes("10:00") });
    // 540 min: 330 el martes y 210 el miércoles desde las 7:30.
    expect(ocupado).toEqual({
      minutos_restantes: 540,
      hasta: col("2026-12-30", "11:00"),
      sin_estimado: 1,
    });
    const carga = cumplimiento.cargaSieteDias(tareas, { ahora: martes("07:30") });
    // Martes a lunes siguiente: martes, miércoles, jueves y lunes (el 1 de enero es festivo).
    expect(carga).toEqual({ minutos: 540, capacidad: 1920, porcentaje: 28 });
  });

  test("indicadores del periodo", () => {
    const desde = col("2026-12-28", "00:00");
    const ahora = martes("17:30");
    const resultado = cumplimiento.indicadores(
      {
        finalizadas: [
          {
            completada_en: martes("16:00"),
            fecha_fin: "2026-12-29",
            tiempo_estimado_min: 60,
            minutos_trabajados: 60,
          },
          {
            completada_en: martes("16:00"),
            fecha_fin: "2026-12-28",
            tiempo_estimado_min: 120,
            minutos_trabajados: 60,
          },
        ],
        programadas: [{ estado: "completada" }, { estado: "pendiente" }],
        periodos: [{ inicio: col("2026-12-28", "07:30"), fin: col("2026-12-28", "17:30") }],
        novedades: [
          { tipo: "falta_material", registrada_en: martes("10:00"), reanudada_en: martes("15:00") },
        ],
        devoluciones: 2,
      },
      { desde, ahora }
    );
    expect(resultado.plazo).toEqual({ porcentaje: 50, a_tiempo: 1, total: 2 });
    expect(resultado.plan).toEqual({ porcentaje: 50, cumplidas: 1, total: 2 });
    expect(resultado.eficiencia).toEqual({
      porcentaje: 150,
      minutos_estimados: 180,
      minutos_trabajados: 120,
    });
    expect(resultado.utilizacion).toEqual({ porcentaje: 50, minutos: 480, laborables: 960 });
    expect(resultado.detenido).toEqual({ total: 180, por_tipo: { falta_material: 180 } });
    expect(resultado.reprocesos).toBe(2);
  });

  test("Mi semana: horas por día frente a la meta", () => {
    const semana = cumplimiento.resumenSemana(
      {
        periodos: [{ inicio: col("2026-12-28", "08:00"), fin: col("2026-12-28", "10:00") }],
        finalizadas: [{ completada_en: martes("09:00"), fecha_fin: "2026-12-29" }],
      },
      { lunes: "2026-12-28", ahora: martes("10:00") }
    );
    expect(semana.dias).toHaveLength(7);
    expect(semana.dias[0]).toMatchObject({ dia: "2026-12-28", minutos: 120, meta: 480 });
    expect(semana.dias[4]).toMatchObject({ dia: "2027-01-01", laborable: false, meta: 0 });
    expect(semana.meta).toBe(1920);
    expect(semana).toMatchObject({ minutos: 120, finalizadas: 1, a_tiempo: 1 });
  });
});

describe("quién ve el panel y asigna (8a-2)", () => {
  const usuario = (cargo, extra = {}) => ({ cargo, rol: "tester", activo: 1, ...extra });

  test("alcance: completo, solo sus etapas o nada", () => {
    expect(alcanceProduccion(usuario("Director de Operaciones y Producción"))).toBe("completo");
    expect(alcanceProduccion(usuario("Jefe Produccion de Equipos"))).toBe("completo");
    expect(alcanceProduccion(usuario("Jefe Sistema Integrado De Gestion"))).toBe("completo");
    expect(alcanceProduccion(usuario(null, { rol: "admin" }))).toBe("completo");
    expect(alcanceProduccion(usuario("Jefe de Proyectos"), { esResponsableDeEtapa: true })).toBe(
      "etapas"
    );
    expect(alcanceProduccion(usuario("Gestor Comercial"))).toBeNull();
    expect(alcanceProduccion(usuario("Operario de Planta"), { esResponsableDeEtapa: true })).toBe(
      null
    );
    expect(alcanceProduccion(null)).toBeNull();
  });

  test("los cuatro supervisores asignan; Calidad no", () => {
    for (const cargo of [
      "Director de Operaciones y Producción",
      "Jefe Produccion de Equipos",
      "Jefe de Produccion e Instalaciones",
      "Jefe de Soporte Tecnico y mantenimiento",
    ]) {
      expect(puedeAsignarOperario(usuario(cargo), { esResponsableDeEtapa: false })).toBe(true);
    }
    expect(
      puedeAsignarOperario(usuario("Jefe Sistema Integrado De Gestion"), {
        esResponsableDeEtapa: false,
      })
    ).toBe(false);
  });

  test("supervisores activos por su cargo (para los avisos)", () => {
    const usuarios = [
      { id: 1, cargo: "Director de Operaciones y Producción", activo: 1 },
      { id: 2, cargo: "Jefe de Soporte Tecnico y mantenimiento", activo: 0 },
      { id: 3, cargo: "Jefe Sistema Integrado De Gestion", activo: 1 },
      { id: 4, cargo: "Jefe de Produccion e Instalaciones", activo: 1 },
    ];
    expect(idsSupervisores(usuarios)).toEqual([1, 4]);
  });

  test("la fecha de fin de una tarea asignada no es anterior a hoy", () => {
    expect(fechaFinPermitida("2026-12-28", "2026-12-29")).toBe(false);
    expect(fechaFinPermitida("2026-12-29", "2026-12-29")).toBe(true);
    expect(fechaFinPermitida(null, "2026-12-29")).toBe(true);
  });
});
