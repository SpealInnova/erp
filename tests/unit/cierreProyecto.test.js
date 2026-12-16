const { faltantesParaCerrar, VERIFICACIONES_CIERRE } = require("../../src/dominio/cierreProyecto");

const completo = {
  con_modelos: true,
  fat_conforme: 10,
  acta_entrega: 3,
  acta_cierre: 4,
  criticas_sin_aprobar: 0,
  oc_sin_pagar: 0,
  requisiciones_abiertas: 0,
};

describe("cierre verificado (Fase 7a)", () => {
  test("con todo no falta nada", () => {
    expect(faltantesParaCerrar(completo, 7)).toEqual([]);
  });

  test("sin modelos no pide la FAT", () => {
    expect(faltantesParaCerrar({ ...completo, con_modelos: false, fat_conforme: null }, 7)).toEqual(
      []
    );
    const conModelos = faltantesParaCerrar({ ...completo, fat_conforme: null }, 7);
    expect(conModelos.map((f) => f.clave)).toEqual(["cierre_fat"]);
    expect(conModelos[0].etiqueta).toBe("Técnico: FAT conforme de cada equipo");
  });

  test("dice qué falta en orden, con cuántos y a dónde ir", () => {
    const faltantes = faltantesParaCerrar(
      {
        con_modelos: false,
        acta_entrega: null,
        acta_cierre: null,
        criticas_sin_aprobar: 2,
        oc_sin_pagar: 1,
        requisiciones_abiertas: 3,
      },
      7
    );
    expect(faltantes.map((f) => f.etiqueta)).toEqual([
      "Técnico: Acta de entrega",
      "Documental: Actividades críticas aprobadas (2 sin aprobar)",
      "Administrativo: Órdenes de compra pagadas o contabilizadas (1 sin pagar)",
      "Administrativo: Requisiciones cerradas (3 abiertas)",
      "Contractual: Acta de cierre con la satisfacción del cliente",
    ]);
    expect(faltantes.every((f) => /Hace falta para cerrar el proyecto\.$/.test(f.efecto))).toBe(
      true
    );
    expect(faltantes[1].accion.enlace).toBe("#/proyectos/7?pestana=actividades");
    expect(faltantes[0].accion.enlace).toBe("#/actas-entrega/nuevo?proyecto=7");
  });

  test("sin proyecto (auditor) no trae acción", () => {
    const [f] = faltantesParaCerrar({ ...completo, acta_cierre: null });
    expect(f.accion).toBeUndefined();
  });

  test("las claves no se repiten", () => {
    const claves = VERIFICACIONES_CIERRE.map((v) => v.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });
});
