const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarCompras } = require("../helpers/compras");
const { crearExpediente, crearCambio, borrarBom } = require("../helpers/bom");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// BOM con ítems (Fase 2c): la lista de materiales del expediente lleva código y
// cantidad; la requisición se llena desde ella, hasta lo que falta por pedir; un
// material fuera de la BOM lleva motivo; con el expediente liberado la BOM solo
// cambia con un cambio de diseño aprobado; la OC le pone el código al material nuevo.
describirSiHayBD("Lista de materiales del expediente (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const u = {};
  const tokens = {};
  const ids = { items: [], requisiciones: [], expedientes: [] };

  const PERFILES = {
    diseno: "Jefe de I+D+i",
    solicitante: "Jefe de Proyectos",
    compras: "Coordinador de Compras",
    almacenista: "Coordinador de Almacén / Almacenista",
  };

  const como = (perfil) => ({ Authorization: `Bearer ${tokens[perfil]}` });
  const api = {
    get: (ruta, perfil = "diseno") => request(app).get(ruta).set(como(perfil)),
    post: (ruta, datos, perfil = "diseno") => request(app).post(ruta).set(como(perfil)).send(datos),
    put: (ruta, datos, perfil = "diseno") => request(app).put(ruta).set(como(perfil)).send(datos),
    del: (ruta, perfil = "diseno") => request(app).delete(ruta).set(como(perfil)),
  };

  const bomDe = (expedienteId) => `/expedientes-diseno/${expedienteId}/bom`;
  const agregar = (expedienteId, linea) => api.post(bomDe(expedienteId), linea);

  let numero = 0;
  async function crearRequisicion(items, datos = {}) {
    numero += 1;
    const r = await api.post(
      "/requisiciones",
      {
        numero_requisicion: `RB${numero}-${sufijo}`.slice(0, 20),
        proyecto_id: ids.proyecto,
        procedencia: "nacional",
        items,
        ...datos,
      },
      "solicitante"
    );
    if (r.status === 201) ids.requisiciones.push(r.body.requisicion.id);
    return r;
  }

  async function crearItem(datos) {
    const r = await api.post(
      "/inventario/items",
      { tipo: "material", unidad: "und", descripcion: "Ítem de la BOM", ...datos },
      "almacenista"
    );
    ids.items.push(r.body.item.id);
    return r.body.item;
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    const q = (sql, p) => pool.query(sql, p).then(([r]) => r);
    for (const [clave, cargo] of Object.entries(PERFILES)) {
      const correo = `bom-${clave}-${sufijo}@speal.test`;
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`BOM ${clave} ${sufijo}`, correo, cargo]
        )
      ).insertId;
      tokens[clave] = jwt.sign({ id: u[clave], correo, rol: "tester" }, process.env.JWT_SECRET, {
        expiresIn: "1h",
      });
    }
    ids.cliente = (
      await q(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
         VALUES (?, 'NIT', ?, ?)`,
        [`Cliente BOM ${sufijo}`, `BOM-${sufijo}`, u.solicitante]
      )
    ).insertId;
    const proyecto = async (nombre) =>
      (
        await q(
          `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
           VALUES (?, ?, ?, 'compras', ?)`,
          [`${nombre}-${sufijo}`.slice(0, 20), ids.cliente, `${nombre} ${sufijo}`, u.solicitante]
        )
      ).insertId;
    ids.proyecto = await proyecto("BOM");
    ids.otroProyecto = await proyecto("BOM2");
    ids.sinBom = await proyecto("BOM3");
    ids.proveedor = (
      await q(
        `INSERT INTO proveedores (nit_cc, razon_social, tipo_persona, origen, clasificacion, created_by)
         VALUES (?, ?, 'juridica', 'nacional', 'productos', ?)`,
        [`PB-${sufijo}`, `Proveedor BOM ${sufijo}`, u.compras]
      )
    ).insertId;
    const expediente = async (proyectoId, estado) => {
      const id = await crearExpediente(pool, {
        proyectoId,
        responsableId: u.diseno,
        estado,
      });
      ids.expedientes.push(id);
      return id;
    };
    // Se liberan por SQL: la BOM se arma por la API con el expediente pendiente y
    // luego se marca liberado (la liberación tiene sus propias pruebas).
    ids.exp = await expediente(ids.proyecto, "pendiente");
    ids.expOtro = await expediente(ids.otroProyecto, "pendiente");
    ids.expPendiente = await expediente(ids.proyecto, "pendiente");
    app = crearApp();

    ids.tamiz = (
      await crearItem({ codigo: `TAM-${sufijo}`, descripcion: "Tamiz 13X", unidad: "kg" })
    ).id;
    ids.valvula = (await crearItem({ codigo: `VAL-${sufijo}`, descripcion: "Válvula 1/2" })).id;
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    await borrarCompras(pool, ids.requisiciones, []);
    await borrarBom(pool, ids.expedientes);
    await borrarCompras(pool, [], ids.items);
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await pool.query("DELETE FROM proveedores WHERE id = ?", [ids.proveedor]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [
      [ids.proyecto, ids.otroProyecto, ids.sinBom],
    ]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [
      [ids.proyecto, ids.otroProyecto, ids.sinBom],
    ]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  const liberar = (expedienteId) =>
    pool.query("UPDATE expedientes_diseno SET estado_liberacion = 'aprobado' WHERE id = ?", [
      expedienteId,
    ]);

  describe("con el expediente pendiente", () => {
    test("una línea del inventario toma descripción y unidad del ítem", async () => {
      const r = await agregar(ids.exp, {
        inventario_item_id: ids.tamiz,
        cantidad: 200,
        descripcion: "otra cosa",
        observaciones: "Lechos A y B",
      });
      expect(r.status).toBe(201);
      ids.lTamiz = r.body.linea.id;
      expect(r.body.linea).toMatchObject({
        tipo_linea: "inventario",
        codigo: `TAM-${sufijo}`,
        descripcion: "Tamiz 13X",
        unidad: "kg",
        cantidad: 200,
        pedido: 0,
        por_pedir: 200,
        cambio_id: null,
      });
      const [aud] = await pool.query(
        "SELECT accion FROM auditoria WHERE tabla = 'bom_items' AND registro_id = ?",
        [ids.lTamiz]
      );
      expect(aud.map((a) => a.accion)).toEqual(["crear"]);
    });

    test("un material nuevo necesita descripción y unidad", async () => {
      const sinDatos = await agregar(ids.exp, { cantidad: 1 });
      expect(sinDatos.status).toBe(400);
      const r = await agregar(ids.exp, {
        descripcion: "Compresor de tornillo 7.5 kW",
        unidad: "und",
        cantidad: 1,
      });
      expect(r.status).toBe(201);
      ids.lCompresor = r.body.linea.id;
      expect(r.body.linea).toMatchObject({ tipo_linea: "nuevo", codigo: null });
    });

    test("se edita y se quita sin cambio de diseño", async () => {
      const v = await agregar(ids.exp, { inventario_item_id: ids.valvula, cantidad: 3 });
      ids.lValvula = v.body.linea.id;
      const r = await api.put(`${bomDe(ids.exp)}/${ids.lValvula}`, {
        inventario_item_id: ids.valvula,
        cantidad: 4,
      });
      expect(r.status).toBe(200);
      expect(r.body.linea.cantidad).toBe(4);
      const extra = await agregar(ids.exp, { descripcion: "Sobra", unidad: "und", cantidad: 1 });
      expect((await api.del(`${bomDe(ids.exp)}/${extra.body.linea.id}`)).status).toBe(204);
      const lista = await api.get(bomDe(ids.exp));
      expect(lista.body.lineas.map((l) => l.id)).toEqual([
        ids.lTamiz,
        ids.lCompresor,
        ids.lValvula,
      ]);
      expect(lista.body.resumen).toEqual({ lineas: 3, por_pedir: 3 });
      expect(lista.body.expediente.liberado).toBe(false);
    });

    test("una línea de otro expediente no se edita por esta ruta (404)", async () => {
      const r = await api.put(`${bomDe(ids.expOtro)}/${ids.lTamiz}`, {
        inventario_item_id: ids.tamiz,
        cantidad: 1,
      });
      expect(r.status).toBe(404);
    });

    test("la BOM de un expediente sin liberar no se pide (409)", async () => {
      const otra = await agregar(ids.expPendiente, {
        descripcion: "Gabinete",
        unidad: "und",
        cantidad: 1,
      });
      ids.lPendiente = otra.body.linea.id;
      const r = await crearRequisicion([{ bom_item_id: ids.lPendiente, cantidad: 1 }]);
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/aún no está liberado/);
    });
  });

  describe("requisición desde la BOM", () => {
    beforeAll(async () => {
      await agregar(ids.expOtro, { descripcion: "Pieza ajena", unidad: "und", cantidad: 5 }).then(
        (r) => {
          ids.lAjena = r.body.linea.id;
        }
      );
      await liberar(ids.exp);
      await liberar(ids.expOtro);
    });

    test("la BOM del proyecto lista solo los expedientes liberados", async () => {
      const r = await api.get(`/proyectos/${ids.proyecto}/bom`, "solicitante");
      expect(r.status).toBe(200);
      expect(r.body.lineas.map((l) => l.id)).toEqual([ids.lTamiz, ids.lCompresor, ids.lValvula]);
      const exp = await api.get(`/expedientes-diseno/${ids.exp}`);
      expect(exp.body.expediente.bom).toEqual({ lineas: 3, por_pedir: 3 });
    });

    test("la línea toma todo de la BOM y no pasa lo que falta por pedir", async () => {
      const demas = await crearRequisicion([{ bom_item_id: ids.lTamiz, cantidad: 201 }]);
      expect(demas.status).toBe(409);
      expect(demas.body.error).toMatch(/falta por pedir 200 kg/);
      const dosLineas = await crearRequisicion([
        { bom_item_id: ids.lTamiz, cantidad: 150 },
        { bom_item_id: ids.lTamiz, cantidad: 60 },
      ]);
      expect(dosLineas.status).toBe(409);

      const r = await crearRequisicion([
        { bom_item_id: ids.lTamiz, cantidad: 120, descripcion: "ignorada" },
        { bom_item_id: ids.lCompresor, cantidad: 1 },
      ]);
      expect(r.status).toBe(201);
      ids.req1 = r.body.requisicion;
      expect(
        ids.req1.items.map((l) => [l.tipo_linea, l.codigo, l.descripcion, l.unidad, l.bom_item_id])
      ).toEqual([
        ["inventario", `TAM-${sufijo}`, "Tamiz 13X", "kg", ids.lTamiz],
        ["nuevo", null, "Compresor de tornillo 7.5 kW", "und", ids.lCompresor],
      ]);
      expect(ids.req1.items[0].bom_expediente).toMatch(/^EXP-/);
      // Fase 3b: cada línea de la BOM guarda la versión del diseño con la que se pidió.
      expect(ids.req1.items.map((l) => [l.version_diseno, l.version_vigente])).toEqual([
        [1, 1],
        [1, 1],
      ]);
      const bom = await api.get(bomDe(ids.exp));
      const tamiz = bom.body.lineas.find((l) => l.id === ids.lTamiz);
      expect([tamiz.pedido, tamiz.por_pedir]).toEqual([120, 80]);
    });

    test("dos requisiciones a la vez no pasan la BOM", async () => {
      const [a, b] = await Promise.all([
        crearRequisicion([{ bom_item_id: ids.lValvula, cantidad: 3 }]),
        crearRequisicion([{ bom_item_id: ids.lValvula, cantidad: 3 }]),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
    });

    test("una línea de la BOM de otro proyecto no entra (400)", async () => {
      const r = await crearRequisicion([{ bom_item_id: ids.lAjena, cantidad: 1 }]);
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/no está en este proyecto/);
    });

    test("una reposición de almacén no sale de la BOM (400)", async () => {
      const [[alm]] = await pool.query("SELECT id FROM centros_costo WHERE codigo = 'ALM'");
      const r = await crearRequisicion([{ bom_item_id: ids.lTamiz, cantidad: 1 }], {
        proyecto_id: null,
        reposicion: true,
        centro_costo_id: alm.id,
      });
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/lista de materiales/);
    });

    test("un material fuera de la BOM lleva motivo; un servicio no", async () => {
      const sinMotivo = await crearRequisicion([{ inventario_item_id: ids.valvula, cantidad: 1 }]);
      expect(sinMotivo.status).toBe(400);
      expect(sinMotivo.body.error).toMatch(/fuera de la BOM/);
      const r = await crearRequisicion([
        { inventario_item_id: ids.valvula, cantidad: 1, motivo_fuera_bom: "Repuesto de montaje" },
        {
          descripcion: "Cinta teflón",
          unidad: "rollo",
          cantidad: 5,
          motivo_fuera_bom: "Consumible",
        },
        { no_inventariable: true, descripcion: "Instalación", unidad: "servicio", cantidad: 1 },
      ]);
      expect(r.status).toBe(201);
      expect(r.body.requisicion.items.map((l) => l.motivo_fuera_bom)).toEqual([
        "Repuesto de montaje",
        "Consumible",
        null,
      ]);
    });

    test("un proyecto sin BOM pide como antes, sin motivo", async () => {
      const r = await crearRequisicion(
        [{ descripcion: "Tornillos", unidad: "und", cantidad: 10 }],
        {
          proyecto_id: ids.sinBom,
        }
      );
      expect(r.status).toBe(201);
      expect(r.body.requisicion.items[0].motivo_fuera_bom).toBeNull();
    });

    test("al editar la requisición, lo suyo cuenta como disponible", async () => {
      const r = await api.put(
        `/requisiciones/${ids.req1.id}`,
        {
          items: [
            { bom_item_id: ids.lTamiz, cantidad: 200 },
            { bom_item_id: ids.lCompresor, cantidad: 1 },
          ],
        },
        "solicitante"
      );
      expect(r.status).toBe(200);
      const demas = await api.put(
        `/requisiciones/${ids.req1.id}`,
        { items: [{ bom_item_id: ids.lTamiz, cantidad: 201 }] },
        "solicitante"
      );
      expect(demas.status).toBe(409);
    });
  });

  describe("con el expediente liberado", () => {
    test("la BOM solo cambia con un cambio de diseño aprobado del mismo expediente", async () => {
      const linea = { descripcion: "Manómetro de glicerina", unidad: "und", cantidad: 2 };
      const sinCambio = await agregar(ids.exp, linea);
      expect(sinCambio.status).toBe(409);
      expect(sinCambio.body.error).toMatch(/cambio de diseño aprobado/);

      const pendiente = await crearCambio(pool, ids.exp, { numero: 1, estado: "pendiente" });
      const deOtro = await crearCambio(pool, ids.expOtro, { numero: 1, estado: "aprobado" });
      expect((await agregar(ids.exp, { ...linea, cambio_id: pendiente })).status).toBe(409);
      expect((await agregar(ids.exp, { ...linea, cambio_id: deOtro })).status).toBe(409);

      ids.cambio = await crearCambio(pool, ids.exp, { numero: 2, estado: "aprobado" });
      const r = await agregar(ids.exp, { ...linea, cambio_id: ids.cambio });
      expect(r.status).toBe(201);
      expect(r.body.linea).toMatchObject({ cambio_id: ids.cambio, cambio_numero: 2 });
      ids.lManometro = r.body.linea.id;
    });

    test("no baja de lo pedido, no quita lo pedido y no cambia su código", async () => {
      const ruta = `${bomDe(ids.exp)}/${ids.lTamiz}`;
      const bajar = await api.put(ruta, {
        inventario_item_id: ids.tamiz,
        cantidad: 100,
        cambio_id: ids.cambio,
      });
      expect(bajar.status).toBe(409);
      expect(bajar.body.error).toMatch(/ya pidió 200 kg para 1 equipo/);
      const codigo = await api.put(ruta, {
        inventario_item_id: ids.valvula,
        cantidad: 300,
        cambio_id: ids.cambio,
      });
      expect(codigo.status).toBe(409);
      expect((await api.del(`${ruta}?cambio_id=${ids.cambio}`)).status).toBe(409);

      const subir = await api.put(ruta, {
        inventario_item_id: ids.tamiz,
        cantidad: 250,
        cambio_id: ids.cambio,
      });
      expect(subir.status).toBe(200);
      expect(subir.body.linea).toMatchObject({ cantidad: 250, pedido: 200, por_pedir: 50 });
      expect(
        (await api.del(`${bomDe(ids.exp)}/${ids.lManometro}?cambio_id=${ids.cambio}`)).status
      ).toBe(204);
    });
  });

  test("la OC le pone el código al material nuevo y la BOM lo hereda", async () => {
    const compresor = await api.post(
      "/inventario/items",
      { tipo: "equipo", codigo: `COMP-${sufijo}`, descripcion: "Compresor 7.5 kW", unidad: "und" },
      "compras"
    );
    expect(compresor.status).toBe(201);
    ids.items.push(compresor.body.item.id);
    // Editar la requisición reemplaza sus líneas: se lee de nuevo.
    const req = (await api.get(`/requisiciones/${ids.req1.id}`, "solicitante")).body.requisicion;
    const lineaReq = req.items.find((l) => l.bom_item_id === ids.lCompresor);
    const r = await api.post(
      "/ordenes-compra",
      {
        requisicion_id: ids.req1.id,
        proveedor_id: ids.proveedor,
        items: [
          {
            requisicion_item_id: lineaReq.id,
            inventario_item_id: compresor.body.item.id,
            cantidad: 1,
            precio_unitario: 1000,
          },
        ],
      },
      "compras"
    );
    expect(r.status).toBe(201);
    const bom = await api.get(bomDe(ids.exp));
    const linea = bom.body.lineas.find((l) => l.id === ids.lCompresor);
    expect(linea).toMatchObject({ tipo_linea: "inventario", codigo: `COMP-${sufijo}` });
    const [aud] = await pool.query(
      "SELECT datos_nuevos FROM auditoria WHERE tabla = 'bom_items' AND registro_id = ? AND accion = 'actualizar'",
      [ids.lCompresor]
    );
    expect(aud).toHaveLength(1);
  });

  test("eliminar la requisición libera lo pedido", async () => {
    const r = await crearRequisicion([{ bom_item_id: ids.lTamiz, cantidad: 50 }]);
    expect(r.status).toBe(201);
    expect((await api.del(`/requisiciones/${r.body.requisicion.id}`, "solicitante")).status).toBe(
      204
    );
    const bom = await api.get(bomDe(ids.exp));
    expect(bom.body.lineas.find((l) => l.id === ids.lTamiz).por_pedir).toBe(50);
  });
});
