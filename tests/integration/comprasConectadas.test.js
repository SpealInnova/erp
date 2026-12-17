const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarCompras } = require("../helpers/compras");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Compras conectadas (Fase 2b): requisición con códigos → OC ligada y con saldo →
// aprobación → recepción en almacén (entradas al neto sin IVA) → entrega al
// proyecto (salidas al promedio) → costo del proyecto antes de IVA.
describirSiHayBD("Compras conectadas (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const u = {};
  const tokens = {};
  const ids = { items: [], requisiciones: [] };

  const PERFILES = {
    solicitante: "Jefe de Proyectos",
    compras: "Coordinador de Compras",
    director: "Director Administrativo y Financiero",
    almacenista: "Coordinador de Almacén / Almacenista",
    gases: "Coordinador de Inventarios de gases",
  };

  const como = (perfil) => ({ Authorization: `Bearer ${tokens[perfil]}` });
  const api = {
    get: (ruta, perfil = "solicitante") => request(app).get(ruta).set(como(perfil)),
    post: (ruta, datos, perfil) => request(app).post(ruta).set(como(perfil)).send(datos),
    put: (ruta, datos, perfil) => request(app).put(ruta).set(como(perfil)).send(datos),
    patch: (ruta, datos, perfil) => request(app).patch(ruta).set(como(perfil)).send(datos),
    del: (ruta, perfil) => request(app).delete(ruta).set(como(perfil)),
  };

  let numero = 0;
  async function crearRequisicion(items, datos = {}) {
    numero += 1;
    const r = await api.post(
      "/requisiciones",
      {
        numero_requisicion: `RC${numero}-${sufijo}`,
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

  async function crearItem(datos, perfil = "almacenista") {
    const r = await api.post(
      "/inventario/items",
      { tipo: "material", unidad: "und", descripcion: "Ítem de compras", ...datos },
      perfil
    );
    if (r.status === 201) ids.items.push(r.body.item.id);
    return r;
  }

  const crearOC = (requisicionId, items, perfil = "compras") =>
    api.post(
      "/ordenes-compra",
      { requisicion_id: requisicionId, proveedor_id: ids.proveedor, items },
      perfil
    );
  const aprobar = (ordenId) =>
    api.patch(`/ordenes-compra/${ordenId}/estado`, { estado: "aprobada_pte_pago" }, "director");
  const recibir = (ordenId, items, perfil = "almacenista", datos = {}) =>
    api.post(`/ordenes-compra/${ordenId}/recepciones`, { items, ...datos }, perfil);
  const entregar = (requisicionId, items, perfil = "almacenista") =>
    api.post(`/requisiciones/${requisicionId}/entregas`, { items }, perfil);
  const itemDe = async (id) => (await api.get(`/inventario/items/${id}`)).body.item;
  const costo = async () => (await api.get(`/proyectos/${ids.proyecto}`)).body.proyecto;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    const q = (sql, p) => pool.query(sql, p).then(([r]) => r);
    for (const [clave, cargo] of Object.entries(PERFILES)) {
      const correo = `compras-${clave}-${sufijo}@speal.test`;
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`Compras ${clave} ${sufijo}`, correo, cargo]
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
        [`Cliente Compras ${sufijo}`, `CC-${sufijo}`, u.solicitante]
      )
    ).insertId;
    ids.proyecto = (
      await q(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id, presupuesto_estimado)
         VALUES (?, ?, ?, 'compras', ?, 1000000)`,
        [`CC-${sufijo}`, ids.cliente, `Proyecto compras ${sufijo}`, u.solicitante]
      )
    ).insertId;
    ids.proveedor = (
      await q(
        `INSERT INTO proveedores (nit_cc, razon_social, tipo_persona, origen, clasificacion, created_by)
         VALUES (?, ?, 'juridica', 'nacional', 'productos', ?)`,
        [`PCC-${sufijo}`, `Proveedor compras ${sufijo}`, u.compras]
      )
    ).insertId;
    app = crearApp();

    ids.cable = (
      await crearItem({ codigo: `CAB-${sufijo}`, descripcion: "Cable 12 AWG", unidad: "m" })
    ).body.item.id;
    ids.valvula = (
      await crearItem({ codigo: `VAL-${sufijo}`, descripcion: "Válvula 1/2" })
    ).body.item.id;
    ids.oxigeno = (
      await crearItem({
        tipo: "gas",
        codigo: `OXI-${sufijo}`,
        descripcion: "Oxígeno",
        unidad: "m3",
      })
    ).body.item.id;
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    await borrarCompras(pool, ids.requisiciones, ids.items);
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await pool.query("DELETE FROM proveedores WHERE id = ?", [ids.proveedor]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  describe("requisición con códigos", () => {
    test("la línea del inventario toma descripción y unidad del ítem", async () => {
      const r = await crearRequisicion([
        { inventario_item_id: ids.cable, cantidad: 100, descripcion: "otra cosa", unidad: "x" },
        { no_inventariable: true, descripcion: "Calibración", cantidad: 1, unidad: "servicio" },
        { descripcion: "Manómetro digital", cantidad: 2, unidad: "und" },
      ]);
      expect(r.status).toBe(201);
      ids.req = r.body.requisicion;
      expect(ids.req.items.map((l) => [l.tipo_linea, l.descripcion, l.unidad, l.codigo])).toEqual([
        ["inventario", "Cable 12 AWG", "m", `CAB-${sufijo}`],
        ["servicio", "Calibración", "servicio", null],
        ["nuevo", "Manómetro digital", "und", null],
      ]);
      expect(ids.req.items[0]).toMatchObject({ por_comprar: 100, por_entregar: 100 });
    });

    test("una línea no puede ser del inventario y servicio a la vez", async () => {
      const r = await crearRequisicion([
        { inventario_item_id: ids.cable, no_inventariable: true, cantidad: 1 },
      ]);
      expect(r.status).toBe(400);
    });

    test("una requisición desde almacén solo lleva líneas con código", async () => {
      const r = await crearRequisicion([{ descripcion: "Tornillo", cantidad: 1, unidad: "und" }], {
        procedencia: "almacen",
      });
      expect(r.status).toBe(400);
    });
  });

  describe("orden de compra ligada", () => {
    const linea = (i) => ids.req.items[i].id;

    test("una línea sin enlace solo puede ser un cargo adicional", async () => {
      const r = await crearOC(ids.req.id, [
        { descripcion: "Cable", cantidad: 1, precio_unitario: 10 },
      ]);
      expect(r.status).toBe(400);
      expect(r.body.error).toContain("cargo adicional");
    });

    test("no compra más de lo pedido", async () => {
      const r = await crearOC(ids.req.id, [
        { requisicion_item_id: linea(0), cantidad: 101, precio_unitario: 2000 },
      ]);
      expect(r.status).toBe(409);
      expect(r.body.error).toContain("el saldo es 100 m");
    });

    test("el material nuevo necesita su código", async () => {
      const r = await crearOC(ids.req.id, [
        { requisicion_item_id: linea(2), cantidad: 2, precio_unitario: 50000 },
      ]);
      expect(r.status).toBe(400);
      expect(r.body.error).toContain("material nuevo");
    });

    test("Compras crea el ítem nuevo, pero sin cantidad inicial", async () => {
      const conCantidad = await crearItem(
        { codigo: `MAN0-${sufijo}`, descripcion: "Manómetro", cantidad_inicial: 3 },
        "compras"
      );
      expect(conCantidad.status).toBe(403);
      const creado = await crearItem(
        { codigo: `MAN-${sufijo}`, descripcion: "Manómetro digital" },
        "compras"
      );
      expect(creado.status).toBe(201);
      ids.manometro = creado.body.item.id;
    });

    test("crea la OC con IVA y descuento; el material nuevo queda con su código", async () => {
      const r = await crearOC(ids.req.id, [
        {
          requisicion_item_id: linea(0),
          cantidad: 60,
          precio_unitario: 2000,
          descuento_pct: 10,
          iva_pct: 19,
        },
        { requisicion_item_id: linea(1), cantidad: 1, precio_unitario: 300000, iva_pct: 19 },
        {
          requisicion_item_id: linea(2),
          inventario_item_id: ids.manometro,
          cantidad: 2,
          precio_unitario: 50000,
          iva_pct: 19,
        },
        { no_inventariable: true, descripcion: "Flete", cantidad: 1, precio_unitario: 20000 },
      ]);
      expect(r.status).toBe(201);
      ids.oc = r.body.orden;
      expect(ids.oc.totales).toEqual({
        bruto: 540000,
        descuento: 12000,
        subtotal: 528000,
        iva: 96520,
        total: 624520,
      });
      expect(ids.oc.items[0]).toMatchObject({ codigo: `CAB-${sufijo}`, neto_unitario: 1800 });
      expect(ids.oc.recepcion.clave).toBe("pendiente");
      const req = (await api.get(`/requisiciones/${ids.req.id}`)).body.requisicion;
      expect(req.items[2]).toMatchObject({
        tipo_linea: "inventario",
        inventario_item_id: ids.manometro,
      });
      expect(req.items[0]).toMatchObject({ comprado: 60, por_comprar: 40 });
    });

    test("un código distinto al de la línea se rechaza", async () => {
      const r = await crearOC(ids.req.id, [
        {
          requisicion_item_id: linea(0),
          inventario_item_id: ids.valvula,
          cantidad: 1,
          precio_unitario: 1,
        },
      ]);
      expect(r.status).toBe(400);
    });

    test("dos OC a la vez no pasan el saldo", async () => {
      const otra = () =>
        crearOC(ids.req.id, [
          { requisicion_item_id: linea(0), cantidad: 30, precio_unitario: 1900 },
        ]);
      const [a, b] = await Promise.all([otra(), otra()]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      const ganadora = a.status === 201 ? a : b;
      const borrar = await api.del(`/ordenes-compra/${ganadora.body.orden.id}`, "compras");
      expect(borrar.status).toBe(204);
    });

    test("con OC, la requisición ya no se edita ni se elimina", async () => {
      const editar = await api.put(
        `/requisiciones/${ids.req.id}`,
        { procedencia: "importacion" },
        "solicitante"
      );
      expect(editar.status).toBe(409);
      const eliminar = await api.del(`/requisiciones/${ids.req.id}`, "solicitante");
      expect(eliminar.status).toBe(409);
    });
  });

  describe("recepción en almacén", () => {
    test("no se recibe una OC sin aprobar", async () => {
      const r = await recibir(ids.oc.id, [
        { orden_compra_item_id: ids.oc.items[0].id, cantidad: 1 },
      ]);
      expect(r.status).toBe(409);
      expect(r.body.error).toContain("no está aprobada");
    });

    test("sin OC aprobada el proyecto no tiene costo; aprobada, las compras directas cuentan", async () => {
      expect(await costo()).toMatchObject({ comprometido: 0, costo_real: 0 });
      expect((await aprobar(ids.oc.id)).status).toBe(200);
      // comprometido: todo antes de IVA; directas: el servicio y el flete.
      expect(await costo()).toMatchObject({
        comprometido: 528000,
        compras_directas: 320000,
        consumido_almacen: 0,
        costo_real: 320000,
      });
    });

    test("Compras no recibe; un servicio no entra al almacén", async () => {
      const deCompras = await recibir(
        ids.oc.id,
        [{ orden_compra_item_id: ids.oc.items[0].id, cantidad: 1 }],
        "compras"
      );
      expect(deCompras.status).toBe(403);
      const servicio = await recibir(ids.oc.id, [
        { orden_compra_item_id: ids.oc.items[1].id, cantidad: 1 },
      ]);
      expect(servicio.status).toBe(400);
    });

    test("recepción parcial: entra al neto sin IVA y avisa al solicitante", async () => {
      const r = await recibir(
        ids.oc.id,
        [
          { orden_compra_item_id: ids.oc.items[0].id, cantidad: 40 },
          { orden_compra_item_id: ids.oc.items[2].id, cantidad: 0 },
        ],
        "almacenista",
        { documento_proveedor: "REM-77" }
      );
      expect(r.status).toBe(201);
      expect(r.body.recepcion.lineas).toEqual([
        expect.objectContaining({ codigo: `CAB-${sufijo}`, cantidad: 40, costo_unitario: 1800 }),
      ]);
      expect(r.body.orden.recepcion.clave).toBe("parcial");
      const cable = await itemDe(ids.cable);
      expect([Number(cable.cantidad), Number(cable.costo_promedio)]).toEqual([40, 1800]);
      const [avisos] = await pool.query(
        "SELECT enlace FROM notificaciones WHERE usuario_id = ? AND tipo = 'recepcion_oc'",
        [u.solicitante]
      );
      expect(avisos.map((a) => a.enlace)).toContain(`#/requisiciones/${ids.req.id}`);
      const porRecibir = (await api.get(`/inventario/por-recibir?q=${ids.oc.numero_oc}`)).body;
      expect(porRecibir.ordenes[0]).toMatchObject({ id: ids.oc.id, lineas_por_recibir: 2 });
    });

    test("no recibe más de lo pendiente", async () => {
      const r = await recibir(ids.oc.id, [
        { orden_compra_item_id: ids.oc.items[0].id, cantidad: 21 },
      ]);
      expect(r.status).toBe(409);
      expect(r.body.error).toContain("el saldo es 20 m");
    });

    test("una versión no quita lo recibido ni lo baja; conserva enlaces", async () => {
      const base = ids.oc.items.map((l) => ({
        id: l.id,
        requisicion_item_id: l.requisicion_item_id,
        inventario_item_id: l.inventario_item_id,
        no_inventariable: Boolean(l.no_inventariable),
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        precio_unitario: l.precio_unitario,
        descuento_pct: l.descuento_pct,
        iva_pct: l.iva_pct,
      }));
      const version = (items) =>
        api.post(
          `/ordenes-compra/${ids.oc.id}/versiones`,
          { motivo: "Ajuste del proveedor", items },
          "compras"
        );
      expect((await version(base.slice(1))).status).toBe(409);
      expect((await version([{ ...base[0], cantidad: 30 }, ...base.slice(1)])).status).toBe(409);
      const bien = await version([{ ...base[0], cantidad: 50 }, ...base.slice(1)]);
      expect(bien.status).toBe(200);
      expect(bien.body.orden.items[0]).toMatchObject({
        id: base[0].id,
        cantidad: 50,
        recibido: 40,
      });
      // cambió el valor: vuelve a aprobación, y con recepciones ya no se elimina
      expect(bien.body.orden.estado).toBe("pte_aprobar");
      expect((await api.del(`/ordenes-compra/${ids.oc.id}`, "compras")).status).toBe(409);
      expect((await aprobar(ids.oc.id)).status).toBe(200);
    });

    test("recepción del resto: queda completa", async () => {
      const r = await recibir(ids.oc.id, [
        { orden_compra_item_id: ids.oc.items[0].id, cantidad: 10 },
        { orden_compra_item_id: ids.oc.items[2].id, cantidad: 2 },
      ]);
      expect(r.status).toBe(201);
      expect(r.body.orden.recepcion.clave).toBe("completa");
      expect(r.body.orden.recepciones).toHaveLength(2);
    });
  });

  describe("entrega al proyecto", () => {
    test("entrega lo recibido al promedio y llega al costo del proyecto", async () => {
      const porEntregar = (
        await api.get(`/inventario/por-entregar?q=${ids.req.numero_requisicion}`)
      ).body;
      expect(porEntregar.requisiciones[0]).toMatchObject({
        id: ids.req.id,
        lineas_por_entregar: 2,
      });
      const r = await entregar(ids.req.id, [
        { requisicion_item_id: ids.req.items[0].id, cantidad: 30 },
        { requisicion_item_id: ids.req.items[2].id, cantidad: 2 },
      ]);
      expect(r.status).toBe(201);
      expect(r.body.requisicion.items[0]).toMatchObject({ entregado: 30, por_entregar: 70 });
      expect(r.body.movimientos.map((m) => m.proyecto_id)).toEqual([ids.proyecto, ids.proyecto]);
      // 30 m × 1800 + 2 × 50000 = 154000
      expect(await costo()).toMatchObject({ consumido_almacen: 154000, costo_real: 474000 });
    });

    test("no entrega más de lo pedido ni lo que no hay", async () => {
      const masDeLoPedido = await entregar(ids.req.id, [
        { requisicion_item_id: ids.req.items[2].id, cantidad: 1 },
      ]);
      expect(masDeLoPedido.status).toBe(409);
      const sinStock = await entregar(ids.req.id, [
        { requisicion_item_id: ids.req.items[0].id, cantidad: 25 },
      ]);
      expect(sinStock.status).toBe(409);
      expect(sinStock.body.error).toContain("No hay suficiente");
    });

    test("un servicio no sale del almacén; una reposición no se entrega", async () => {
      const servicio = await entregar(ids.req.id, [
        { requisicion_item_id: ids.req.items[1].id, cantidad: 1 },
      ]);
      expect(servicio.status).toBe(400);
      const [[alm]] = await pool.query("SELECT id FROM centros_costo WHERE codigo = 'ALM'");
      const reposicion = await crearRequisicion([{ inventario_item_id: ids.cable, cantidad: 5 }], {
        proyecto_id: null,
        reposicion: true,
        centro_costo_id: alm.id,
      });
      expect(reposicion.status).toBe(201);
      const r = await entregar(reposicion.body.requisicion.id, [
        { requisicion_item_id: reposicion.body.requisicion.items[0].id, cantidad: 1 },
      ]);
      expect(r.status).toBe(409);
    });
  });

  describe("requisición desde almacén", () => {
    test("avisa a almacén, se entrega en partes y se cierra sola", async () => {
      await api.post(
        `/inventario/items/${ids.valvula}/movimientos`,
        { tipo: "entrada", cantidad: 10, costo_unitario: 12000 },
        "almacenista"
      );
      const r = await crearRequisicion([{ inventario_item_id: ids.valvula, cantidad: 4 }], {
        procedencia: "almacen",
      });
      expect(r.status).toBe(201);
      const req = r.body.requisicion;
      const [avisos] = await pool.query(
        "SELECT usuario_id FROM notificaciones WHERE tipo = 'requisicion_almacen' AND enlace = ?",
        [`#/requisiciones/${req.id}`]
      );
      expect(avisos.map((a) => a.usuario_id)).toContain(u.almacenista);

      const primera = await entregar(req.id, [
        { requisicion_item_id: req.items[0].id, cantidad: 1 },
      ]);
      expect(primera.status).toBe(201);
      expect(primera.body).toMatchObject({ cerrada: false });
      const resto = await entregar(req.id, [{ requisicion_item_id: req.items[0].id, cantidad: 3 }]);
      expect(resto.status).toBe(201);
      expect(resto.body.cerrada).toBe(true);
      expect(resto.body.requisicion.estado).toBe("cerrada");
    });

    test("el de gases entrega gases, no materiales", async () => {
      await api.post(
        `/inventario/items/${ids.oxigeno}/movimientos`,
        { tipo: "entrada", cantidad: 50, costo_unitario: 3000 },
        "gases"
      );
      const r = await crearRequisicion(
        [
          { inventario_item_id: ids.oxigeno, cantidad: 10 },
          { inventario_item_id: ids.valvula, cantidad: 1 },
        ],
        { procedencia: "almacen" }
      );
      const [gas, valvula] = r.body.requisicion.items;
      const ambos = await entregar(
        r.body.requisicion.id,
        [
          { requisicion_item_id: gas.id, cantidad: 10 },
          { requisicion_item_id: valvula.id, cantidad: 1 },
        ],
        "gases"
      );
      expect(ambos.status).toBe(403);
      const soloGas = await entregar(
        r.body.requisicion.id,
        [{ requisicion_item_id: gas.id, cantidad: 10 }],
        "gases"
      );
      expect(soloGas.status).toBe(201);
    });
  });

  describe("estados de la requisición", () => {
    test("no pasa a convertida a OC sin una OC", async () => {
      const r = await crearRequisicion([{ descripcion: "Brida", cantidad: 1, unidad: "und" }]);
      const id = r.body.requisicion.id;
      expect(
        (await api.patch(`/requisiciones/${id}/estado`, { estado: "en_cotizacion" }, "solicitante"))
          .status
      ).toBe(200);
      const sinOC = await api.patch(
        `/requisiciones/${id}/estado`,
        { estado: "convertida_oc" },
        "solicitante"
      );
      expect(sinOC.status).toBe(409);
      // y una de compra no se cierra desde solicitada
      const otra = await crearRequisicion([{ descripcion: "Brida", cantidad: 1, unidad: "und" }]);
      const cerrar = await api.patch(
        `/requisiciones/${otra.body.requisicion.id}/estado`,
        { estado: "cerrada" },
        "solicitante"
      );
      expect(cerrar.status).toBe(409);
    });
  });
});
