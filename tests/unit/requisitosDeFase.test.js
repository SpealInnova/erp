const {
  REQUISITOS_DE_FASE,
  ACTIVIDADES_CON_DOCUMENTO,
  DOCUMENTOS,
  faltantesParaPasar,
  actividadConDocumento,
  enlaceDocumento,
} = require("../../src/dominio/requisitosDeFase");
const {
  ESTADOS,
  puedeRetroceder,
  fasesAnteriores,
  faseSiguiente,
} = require("../../src/dominio/estadoProyecto");
const { obtenerActividadesPorFase } = require("../../src/dominio/actividadesCatalogoProyecto");

// Fase 1 del plan de desconexiones: lo que exige cada fase y las actividades que se marcan solas.
describe("requisitos de fase", () => {
  const SIN_NADA = {};

  test.each([
    [ESTADOS.DISENO, "cotizacion_aceptada"],
    [ESTADOS.COMPRAS, "expediente_liberado"],
    [ESTADOS.PRODUCCION, "oc_aprobada"],
    [ESTADOS.CALIDAD_FAT, "equipo"],
    [ESTADOS.LOGISTICA, "validacion_conforme"],
    [ESTADOS.INSTALACION, "acta_entrega"],
    [ESTADOS.SEGUIMIENTO, "acta_cierre"],
  ])("pasar a %s exige %s", (fase, clave) => {
    const faltantes = faltantesParaPasar(fase, SIN_NADA, 7);
    expect(faltantes).toHaveLength(1);
    expect(faltantes[0]).toMatchObject({
      clave,
      etiqueta: DOCUMENTOS[clave].etiqueta,
      afecta: expect.any(Array),
      accion: { texto: expect.any(String), enlace: expect.stringMatching(/^#\//) },
    });
    expect(faltantes[0].efecto).toMatch(/Hace falta para pasar a/);
    expect(faltantesParaPasar(fase, { [clave]: 12 }, 7)).toEqual([]);
  });

  test.each([ESTADOS.PLANEACION, ESTADOS.SAT, ESTADOS.CERRADO, ESTADOS.CANCELADO])(
    "%s no exige documento",
    (fase) => {
      expect(faltantesParaPasar(fase, SIN_NADA, 7)).toEqual([]);
    }
  );

  test("sin proyecto no trae la acción", () => {
    expect(faltantesParaPasar(ESTADOS.DISENO, SIN_NADA)[0].accion).toBeUndefined();
  });

  test("el enlace de la acción lleva el proyecto cuando se crea desde él", () => {
    const [acta] = faltantesParaPasar(ESTADOS.INSTALACION, SIN_NADA, 7);
    expect(acta.accion.enlace).toBe("#/actas-entrega/nuevo?proyecto=7");
  });

  test("las 10 actividades existen en la plantilla de su fase", () => {
    expect(ACTIVIDADES_CON_DOCUMENTO).toHaveLength(10);
    ACTIVIDADES_CON_DOCUMENTO.forEach(({ fase, descripcion, clave }) => {
      expect(obtenerActividadesPorFase(fase).map((a) => a.descripcion)).toContain(descripcion);
      expect(DOCUMENTOS[clave]).toBeDefined();
    });
  });

  // Decisión del usuario del 2026-12-07: el proyecto ya existe con código y cliente.
  test("las 3 de creación del proyecto se marcan solas con el proyecto", () => {
    const creacion = ACTIVIDADES_CON_DOCUMENTO.filter((a) => a.clave === "proyecto");
    expect(creacion.map((a) => a.descripcion)).toEqual([
      "Crear proyecto en el sistema",
      "Asignar código del proyecto",
      "Registrar cliente / área solicitante",
    ]);
    creacion.forEach((a) => expect(a.fase).toBe(ESTADOS.PLANEACION));
    expect(enlaceDocumento("proyecto", 9)).toBe("#/proyectos/9");
  });

  test("solo las actividades de plantilla de su fase quedan ligadas", () => {
    const base = { descripcion: "Generar orden de compra", fase: ESTADOS.COMPRAS };
    expect(actividadConDocumento({ ...base, origen: "plantilla" }).clave).toBe("orden_compra");
    expect(actividadConDocumento({ ...base, origen: "manual" })).toBeNull();
    expect(
      actividadConDocumento({ ...base, origen: "plantilla", fase: ESTADOS.DISENO })
    ).toBeNull();
    expect(
      actividadConDocumento({ descripcion: "Elaborar planos", origen: "plantilla" })
    ).toBeNull();
  });

  test("cada requisito apunta a un documento conocido y a una fase distinta", () => {
    const fases = REQUISITOS_DE_FASE.map((r) => r.fase);
    expect(new Set(fases).size).toBe(fases.length);
    REQUISITOS_DE_FASE.forEach((r) => expect(DOCUMENTOS[r.clave]).toBeDefined());
  });

  test("enlace al documento según su tipo", () => {
    expect(enlaceDocumento("orden_compra", 5)).toBe("#/ordenes-compra/5");
    expect(enlaceDocumento("expediente_diseno", 3)).toBe("#/expedientes-diseno/3");
    expect(enlaceDocumento("otro", 3)).toBeNull();
    expect(enlaceDocumento("acta_cierre", null)).toBeNull();
  });
});

describe("devolver el proyecto a una fase anterior", () => {
  test.each([
    [ESTADOS.CALIDAD_FAT, ESTADOS.PRODUCCION, true],
    [ESTADOS.LOGISTICA, ESTADOS.DISENO, true],
    [ESTADOS.PLANEACION, ESTADOS.PROSPECTO, true],
    [ESTADOS.PRODUCCION, ESTADOS.CALIDAD_FAT, false],
    [ESTADOS.PRODUCCION, ESTADOS.PRODUCCION, false],
    [ESTADOS.PROSPECTO, ESTADOS.PLANEACION, false],
    [ESTADOS.CERRADO, ESTADOS.SEGUIMIENTO, false],
    [ESTADOS.CANCELADO, ESTADOS.DISENO, false],
    [ESTADOS.SEGUIMIENTO, ESTADOS.CANCELADO, false],
  ])("de %s a %s → %s", (actual, destino, esperado) => {
    expect(puedeRetroceder(actual, destino)).toBe(esperado);
  });

  test("fases anteriores y siguiente", () => {
    expect(fasesAnteriores(ESTADOS.COMPRAS)).toEqual([
      ESTADOS.PROSPECTO,
      ESTADOS.PLANEACION,
      ESTADOS.DISENO,
    ]);
    expect(fasesAnteriores(ESTADOS.PROSPECTO)).toEqual([]);
    expect(fasesAnteriores(ESTADOS.CERRADO)).toEqual([]);
    expect(faseSiguiente(ESTADOS.COMPRAS)).toBe(ESTADOS.PRODUCCION);
    expect(faseSiguiente(ESTADOS.SEGUIMIENTO)).toBeNull();
    expect(faseSiguiente(ESTADOS.CANCELADO)).toBeNull();
  });
});
