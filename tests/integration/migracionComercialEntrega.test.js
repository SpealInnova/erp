const fs = require("fs");
const path = require("path");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// 096, 098, 099 y 102 (solo datos, Fase 4 aprobada el 2026-12-10): la cotización de origen se
// liga a su proyecto; los ítems de las actas de entrega, a su equipo; el acta de cierre, a la
// única acta de entrega de su proyecto; el presupuesto vacío, a la suma antes de IVA. Lo que no
// se puede decidir solo queda por revisar. Se corren acotadas a los registros de esta prueba.
describirSiHayBD("Migraciones 096, 098, 099 y 102: comercial, entrega y servicio", () => {
  let pool;
  const s = sufijoUnico();
  const ids = {};

  const sqlDe = (archivo) =>
    fs
      .readFileSync(path.join(__dirname, "..", "..", "migrations", archivo), "utf8")
      .trim()
      .replace(/;$/, "");
  const lista = (valores) => valores.map(Number).join(", ");
  const correr = async () => {
    await pool.query(
      `${sqlDe("096_cotizaciones_proyecto_existentes.sql")} AND c.id IN (${lista([ids.q1, ids.q2])})`
    );
    await pool.query(
      `${sqlDe("098_acta_entrega_items_equipo_existentes.sql")} AND ai.acta_id = ${Number(ids.a1)}`
    );
    await pool.query(
      `${sqlDe("099_actas_cierre_acta_entrega_existentes.sql")} AND c.id IN (${lista([ids.c1, ids.c2])})`
    );
    await pool.query(
      `${sqlDe("102_proyectos_presupuesto_desde_cotizaciones.sql")} AND p.id IN (${lista([ids.p1, ids.p4])})`
    );
  };

  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    return r.insertId;
  }
  const valor = async (tabla, columna, id) =>
    (await pool.query(`SELECT ${columna} AS v FROM ${tabla} WHERE id = ?`, [id]))[0][0].v;

  beforeAll(async () => {
    pool = crearPool();
    ids.usuario = await insertar("usuarios", {
      nombre: `Migración F4 ${s}`,
      correo: `migracion-f4-${s}@speal.test`,
      password_hash: "x",
      rol: "tester",
      activo: 1,
    });
    const cliente = (letra) =>
      insertar("clientes", {
        nombre_razon_social: `Cliente MF4${letra} ${s}`,
        tipo_identificacion: "NIT",
        numero_identificacion: `MF4${letra}-${s}`,
        created_by: ids.usuario,
      });
    ids.cliente = await cliente("A");
    ids.otroCliente = await cliente("B");
    const proyecto = (n, datos = {}) =>
      insertar("proyectos", {
        codigo_pry: `MF4-${n}-${s}`.slice(0, 20),
        cliente_id: ids.cliente,
        nombre_proyecto: `Migración F4 ${n}`,
        estado: "diseno",
        responsable_id: ids.usuario,
        ...datos,
      });
    const cotizacion = async (n, valorUnitario) => {
      const id = await insertar("cotizaciones", {
        numero_cotizacion: `COT-MF4${n}-${s}`.slice(0, 20),
        cliente_id: ids.cliente,
        asesor_comercial_id: ids.usuario,
        estado: "aceptada",
        created_by: ids.usuario,
      });
      await insertar("cotizacion_items", {
        cotizacion_id: id,
        descripcion: "Planta",
        cantidad: 2,
        valor_unitario: valorUnitario,
        descuento_porcentaje: 10,
        iva_porcentaje: 19,
      });
      return id;
    };
    // q1: origen de un solo proyecto (p1, sin presupuesto). q2: origen de p2 y p3 (por revisar).
    // p4: ya ligada (q4) y con un presupuesto cargado que no cuadra (no se toca).
    ids.q1 = await cotizacion(1, 1000);
    ids.q2 = await cotizacion(2, 500);
    ids.p1 = await proyecto(1, { cotizacion_id: ids.q1 });
    ids.p2 = await proyecto(2, { cotizacion_id: ids.q2 });
    ids.p3 = await proyecto(3, { cotizacion_id: ids.q2 });
    ids.p4 = await proyecto(4, { presupuesto_estimado: 5 });
    ids.q4 = await cotizacion(4, 700);
    await pool.query("UPDATE cotizaciones SET proyecto_id = ? WHERE id = ?", [ids.p4, ids.q4]);

    const equipo = (serial, clienteId) =>
      insertar("equipos", {
        numero_serie: serial,
        cliente_id: clienteId,
        proyecto_id: ids.p1,
        descripcion: "Planta",
        origen: "historico",
      });
    ids.equipo = await equipo(`SN-MF4-${s}`, ids.cliente);
    ids.equipoAjeno = await equipo(`SN-MF4X-${s}`, ids.otroCliente);

    const actaEntrega = (proyectoId, n) =>
      insertar("actas_entrega_equipos", {
        numero_acta: `AEE-MF4${n}-${s}`.slice(0, 20),
        proyecto_id: proyectoId,
        cliente_id: ids.cliente,
        objeto: "Entrega",
        entregante_id: ids.usuario,
        receptor_nombre: "Receptor",
        fecha_elaboracion: "2026-12-01",
        created_by: ids.usuario,
      });
    // p1 tiene una sola acta de entrega; p2, dos.
    ids.a1 = await actaEntrega(ids.p1, 1);
    ids.a2 = await actaEntrega(ids.p2, 2);
    ids.a3 = await actaEntrega(ids.p2, 3);
    const item = (serial) =>
      insertar("acta_entrega_items", {
        acta_id: ids.a1,
        descripcion_equipo: "Ítem",
        cantidad: 1,
        numero_serie: serial,
        cumple: "si",
      });
    ids.iEquipo = await item(`SN-MF4-${s}`);
    ids.iDesconocido = await item(`SN-NO-EXISTE-${s}`);
    ids.iSinSerial = await item(null);
    ids.iAjeno = await item(`SN-MF4X-${s}`);

    const cierre = (proyectoId, n) =>
      insertar("actas_cierre_satisfaccion", {
        numero_acta: `ACS-MF4${n}-${s}`.slice(0, 20),
        proyecto_id: proyectoId,
        cliente_id: ids.cliente,
        tipo_entrega: "venta",
        tipo_documento_referencia: "contrato",
        objeto: "Cierre",
        responsable_entrega_id: ids.usuario,
        receptor_cliente_nombre: "Receptor",
        fecha_elaboracion: "2026-12-05",
      });
    ids.c1 = await cierre(ids.p1, 1);
    ids.c2 = await cierre(ids.p2, 2);

    await correr();
  });

  afterAll(async () => {
    const proyectos = [ids.p1, ids.p2, ids.p3, ids.p4];
    const cotizaciones = [ids.q1, ids.q2, ids.q4];
    await pool.query("DELETE FROM actas_cierre_satisfaccion WHERE id IN (?)", [[ids.c1, ids.c2]]);
    await pool.query("DELETE FROM acta_entrega_items WHERE acta_id = ?", [ids.a1]);
    await pool.query("DELETE FROM actas_entrega_equipos WHERE id IN (?)", [[ids.a1, ids.a2, ids.a3]]);
    await pool.query("DELETE FROM equipos WHERE id IN (?)", [[ids.equipo, ids.equipoAjeno]]);
    await pool.query("DELETE FROM cotizacion_items WHERE cotizacion_id IN (?)", [cotizaciones]);
    await pool.query("DELETE FROM cotizaciones WHERE id IN (?)", [cotizaciones]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id IN (?)", [[ids.cliente, ids.otroCliente]]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  test("096: la cotización de origen de un solo proyecto queda ligada; la de varios, por revisar", async () => {
    expect(await valor("cotizaciones", "proyecto_id", ids.q1)).toBe(ids.p1);
    expect(await valor("cotizaciones", "proyecto_id", ids.q2)).toBeNull();
  });

  test("098: el ítem con un serial del registro (mismo cliente) queda ligado; los demás, por revisar", async () => {
    expect(await valor("acta_entrega_items", "equipo_id", ids.iEquipo)).toBe(ids.equipo);
    expect(await valor("acta_entrega_items", "no_serializado", ids.iEquipo)).toBe(0);
    for (const item of [ids.iDesconocido, ids.iSinSerial, ids.iAjeno]) {
      expect(await valor("acta_entrega_items", "equipo_id", item)).toBeNull();
      expect(await valor("acta_entrega_items", "no_serializado", item)).toBeNull();
    }
  });

  test("099: el cierre toma la única acta de entrega de su proyecto; con varias, por revisar", async () => {
    expect(await valor("actas_cierre_satisfaccion", "acta_entrega_id", ids.c1)).toBe(ids.a1);
    expect(await valor("actas_cierre_satisfaccion", "acta_entrega_id", ids.c2)).toBeNull();
  });

  test("102: el presupuesto vacío toma la suma antes de IVA; el cargado no se toca", async () => {
    // 2 × 1000 × 0,9 = 1800 (sin IVA)
    expect(Number(await valor("proyectos", "presupuesto_estimado", ids.p1))).toBe(1800);
    expect(Number(await valor("proyectos", "presupuesto_estimado", ids.p4))).toBe(5);
    expect(await valor("proyectos", "presupuesto_estimado", ids.p2)).toBeNull();
  });

  test("se pueden repetir sin cambiar el resultado", async () => {
    await correr();
    expect(await valor("cotizaciones", "proyecto_id", ids.q1)).toBe(ids.p1);
    expect(await valor("cotizaciones", "proyecto_id", ids.q2)).toBeNull();
    expect(await valor("acta_entrega_items", "equipo_id", ids.iEquipo)).toBe(ids.equipo);
    expect(await valor("actas_cierre_satisfaccion", "acta_entrega_id", ids.c1)).toBe(ids.a1);
    expect(Number(await valor("proyectos", "presupuesto_estimado", ids.p1))).toBe(1800);
  });
});
