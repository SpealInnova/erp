const {
  MAPA,
  TIPOS,
  PASOS_EXPEDIENTE,
  VISTAS_ALMACEN,
  lugarDe,
  destinoDe,
} = require("../../src/dominio/destinosActividades");
const { CATALOGO_ACTIVIDADES_PROYECTO } = require("../../src/dominio/actividadesCatalogoProyecto");
const { ACTIVIDADES_CON_DOCUMENTO } = require("../../src/dominio/requisitosDeFase");
const { ESTADOS } = require("../../src/dominio/estadoProyecto");
const { TIPOS_SERVICIO } = require("../../src/dominio/tiposServicio");

// "Ir a…" de cada actividad (plan aprobado por el usuario el 2026-12-07).
describe("dónde se hace cada actividad", () => {
  const PROYECTO = { id: 7, codigo_pry: "PRY-2026-019" };
  const plantilla = (fase, descripcion) => ({ id: 31, fase, descripcion, origen: "plantilla" });
  const destino = (fase, descripcion, ids = {}) =>
    destinoDe(plantilla(fase, descripcion), { proyecto: PROYECTO, ids });

  test("el mapa cubre las 177 actividades de la plantilla, una vez cada una", () => {
    expect(CATALOGO_ACTIVIDADES_PROYECTO).toHaveLength(177);
    CATALOGO_ACTIVIDADES_PROYECTO.forEach((a) => {
      expect({ actividad: `${a.fase} · ${a.descripcion}`, lugar: lugarDe(a) }).toEqual({
        actividad: `${a.fase} · ${a.descripcion}`,
        lugar: expect.any(Array),
      });
    });
    const enMapa = Object.entries(MAPA).flatMap(([fase, porDescripcion]) =>
      Object.keys(porDescripcion).map((d) => `${fase} · ${d}`)
    );
    const enCatalogo = CATALOGO_ACTIVIDADES_PROYECTO.map((a) => `${a.fase} · ${a.descripcion}`);
    expect(enMapa.sort()).toEqual(enCatalogo.sort());
  });

  test("cada lugar es de un tipo conocido y con datos válidos", () => {
    Object.values(MAPA)
      .flatMap((porDescripcion) => Object.values(porDescripcion))
      .forEach(([tipo, a]) => {
        expect(TIPOS).toContain(tipo);
        if (tipo === "expediente") expect(PASOS_EXPEDIENTE[a]).toBeDefined();
        if (tipo === "almacen") expect(VISTAS_ALMACEN[a]).toBeDefined();
        if (tipo === "reporte") expect(TIPOS_SERVICIO).toContain(a);
      });
  });

  test("las actividades que se marcan solas tienen un lugar al que ir", () => {
    ACTIVIDADES_CON_DOCUMENTO.forEach(({ fase, descripcion }) => {
      expect(destino(fase, descripcion)).not.toBeNull();
    });
  });

  test("sin registro en el ERP o manual: sin destino (se marca en el Gantt)", () => {
    expect(destino(ESTADOS.PRODUCCION, "Instalar mangueras")).toBeNull();
    expect(destino(ESTADOS.PLANEACION, "Elaborar cronograma inicial")).toBeNull();
    const manual = { ...plantilla(ESTADOS.DISENO, "Elaborar planos"), origen: "manual" };
    expect(destinoDe(manual, { proyecto: PROYECTO })).toBeNull();
    expect(destinoDe(plantilla(ESTADOS.DISENO, "Otra cosa"), { proyecto: PROYECTO })).toBeNull();
  });

  test("campo de la ficha: abre Datos y resalta el campo", () => {
    expect(destino(ESTADOS.PLANEACION, "Definir línea de negocio")).toEqual({
      tipo: "campo",
      texto: "Ir a Línea de negocio",
      enlace: "#/proyectos/7?pestana=datos&resaltar=linea_negocio",
      seMarcaSola: false,
    });
    expect(destino(ESTADOS.PLANEACION, "Definir recursos requeridos").enlace).toBe(
      "#/proyectos/7?pestana=actividades&resaltar=responsables-planeacion"
    );
  });

  test("expediente: el paso si existe, crearlo si no", () => {
    expect(destino(ESTADOS.DISENO, "Elaborar planos", { expediente: 12 })).toMatchObject({
      texto: "Ir a Salidas de diseño del expediente",
      enlace: "#/expedientes-diseno/12?paso=salidas",
    });
    expect(
      destino(ESTADOS.DISENO, "Elaborar listado de materiales", { expediente: 12 }).enlace
    ).toBe("#/expedientes-diseno/12?paso=salidas&resaltar=bom");
    expect(destino(ESTADOS.DISENO, "Elaborar planos")).toMatchObject({
      texto: "Crear el expediente de diseño",
      enlace: "#/expedientes-diseno/nuevo?proyecto=7",
    });
    expect(destino(ESTADOS.PRODUCCION, "Instalar placa técnica", { expediente: 12 }).enlace).toBe(
      "#/expedientes-diseno/12?resaltar=numero_serie"
    );
  });

  test("compras: requisición desde la BOM y OC con su requisición", () => {
    expect(
      destino(ESTADOS.DISENO, "Crear requisición de materiales", { expediente_liberado: 4 }).enlace
    ).toBe("#/requisiciones/nuevo?expediente=4");
    expect(destino(ESTADOS.DISENO, "Crear requisición de materiales").enlace).toBe(
      "#/requisiciones/nuevo?proyecto=7"
    );
    expect(destino(ESTADOS.COMPRAS, "Generar orden de compra", { requisicion: 3 }).enlace).toBe(
      "#/ordenes-compra/nuevo?requisicion=3"
    );
    // Sin requisición no hay OC: primero la requisición.
    expect(destino(ESTADOS.COMPRAS, "Generar orden de compra")).toMatchObject({
      texto: "Crear la requisición",
      enlace: "#/requisiciones/nuevo?proyecto=7",
    });
    expect(
      destino(ESTADOS.COMPRAS, "Hacer seguimiento a orden de compra", {
        orden_compra: 2,
        orden_compra_abierta: 5,
      }).enlace
    ).toBe("#/ordenes-compra/5");
  });

  test("almacén filtrado por el proyecto", () => {
    expect(destino(ESTADOS.COMPRAS, "Recibir materiales").enlace).toBe(
      "#/almacen/por-recibir?q=PRY-2026-019"
    );
    expect(destino(ESTADOS.PRODUCCION, "Verificar componentes recibidos").enlace).toBe(
      "#/almacen/movimientos?proyecto=7"
    );
    expect(destino(ESTADOS.COMPRAS, "Validar disponibilidad en inventario").enlace).toBe(
      "#/almacen"
    );
  });

  test("actas y reportes: el del proyecto o uno nuevo", () => {
    expect(destino(ESTADOS.LOGISTICA, "Elaborar lista de empaque").enlace).toBe(
      "#/actas-entrega/nuevo?proyecto=7"
    );
    expect(
      destino(ESTADOS.LOGISTICA, "Elaborar lista de empaque", { acta_entrega: 8 }).enlace
    ).toBe("#/actas-entrega/8");
    expect(
      destino(ESTADOS.SAT, "Realizar prueba de pureza en sitio", { numero_serie: "SN-1" })
    ).toMatchObject({
      texto: "Crear el reporte de validación",
      enlace: "#/reportes-servicio/nuevo?serie=SN-1&tipo=validacion",
    });
    expect(
      destino(ESTADOS.SEGUIMIENTO, "Realizar soporte remoto", { reportes: { asistencia: 6 } })
        .enlace
    ).toBe("#/reportes-servicio/6");
  });

  test("evidencias: la actividad en el Gantt con sus evidencias abiertas", () => {
    expect(destino(ESTADOS.INSTALACION, "Registrar evidencia fotográfica").enlace).toBe(
      "#/proyectos/7/actividades/31?evidencias=1"
    );
  });

  test("seMarcaSola llega desde el servicio", () => {
    const a = plantilla(ESTADOS.PLANEACION, "Registrar cliente / área solicitante");
    expect(destinoDe(a, { proyecto: PROYECTO, seMarcaSola: true }).seMarcaSola).toBe(true);
  });
});
