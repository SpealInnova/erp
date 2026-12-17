const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarCompras } = require("../helpers/compras");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 7c (retroalimentación de Calidad, decisiones del 2026-12-16): centros de costo y tipo de
// requisición (fila 5.2), niveles de aprobación de OC por monto e inspección al recibir (5.6).
describirSiHayBD("Compras y almacén con controles de Calidad (Fase 7c, integración)", () => {
  let app;
  let pool;
  const s = sufijoUnico();
  const u = {};
  const ids = { items: [], requisiciones: [], centros: [], niveles: [] };
  // Un monto que solo usa esta prueba: el nivel alto no cruza las OC de las demás.
  const MONTO_ALTO = 900000000;

  const PERFILES = {
    gerente: "Gerente General",
    director: "Director Administrativo y Financiero",
    operaciones: "Director de Operaciones y Producción",
    compras: "Coordinador de Compras",
    almacenista: "Coordinador de Almacén / Almacenista",
    sig: "Jefe Sistema Integrado De Gestion",
    solicitante: "Jefe de Proyectos",
  };
  const como = (perfil) => ({
    Authorization: `Bearer ${jwt.sign({ id: u[perfil], rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const api = {
    get: (ruta, perfil = "solicitante") => request(app).get(ruta).set(como(perfil)),
    post: (ruta, datos, perfil) => request(app).post(ruta).set(como(perfil)).send(datos),
    put: (ruta, datos, perfil) => request(app).put(ruta).set(como(perfil)).send(datos),
    patch: (ruta, datos, perfil) => request(app).patch(ruta).set(como(perfil)).send(datos),
    del: (ruta, perfil) => request(app).delete(ruta).set(como(perfil)),
  };
  const q = (sql, p) => pool.query(sql, p).then(([r]) => r);

  let numero = 0;
  async function crearRequisicion(datos, perfil = "solicitante") {
    numero += 1;
    const r = await api.post(
      "/requisiciones",
      { numero_requisicion: `RQ7C${numero}-${s}`.slice(0, 20), procedencia: "nacional", ...datos },
      perfil
    );
    if (r.status === 201) ids.requisiciones.push(r.body.requisicion.id);
    return r;
  }
  async function crearItem(datos) {
    const r = await api.post(
      "/inventario/items",
      { tipo: "material", unidad: "und", ...datos },
      "almacenista"
    );
    if (r.status === 201) ids.items.push(r.body.item.id);
    return r.body.item;
  }
  const crearOC = (requisicion, items, perfil = "compras") =>
    api.post(
      "/ordenes-compra",
      { requisicion_id: requisicion.id, proveedor_id: ids.proveedor, items },
      perfil
    );
  const aprobar = (ordenId, perfil) =>
    api.patch(`/ordenes-compra/${ordenId}/estado`, { estado: "aprobada_pte_pago" }, perfil);
  const centroDe = async (codigo) =>
    (await q("SELECT id FROM centros_costo WHERE codigo = ?", [codigo]))[0].id;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    for (const [clave, cargo] of Object.entries(PERFILES)) {
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`7c ${clave} ${s}`, `7c-${clave}-${s}@speal.test`, cargo]
        )
      ).insertId;
    }
    ids.cliente = (
      await q(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
         VALUES (?, 'NIT', ?, ?)`,
        [`Cliente 7c ${s}`, `7C-${s}`, u.gerente]
      )
    ).insertId;
    ids.proyecto = (
      await q(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
         VALUES (?, ?, ?, 'compras', ?)`,
        [`PRY-7C-${s}`.slice(0, 20), ids.cliente, `Proyecto 7c ${s}`, u.solicitante]
      )
    ).insertId;
    ids.proveedor = (
      await q(
        `INSERT INTO proveedores (nit_cc, razon_social, tipo_persona, origen, clasificacion, created_by)
         VALUES (?, ?, 'juridica', 'nacional', 'productos', ?)`,
        [`P7C-${s}`, `Proveedor 7c ${s}`, u.compras]
      )
    ).insertId;
    ids.mto = await centroDe("MTO");
    app = crearApp();
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    await borrarCompras(pool, ids.requisiciones, ids.items);
    if (ids.niveles.length)
      await q("DELETE FROM niveles_aprobacion WHERE id IN (?)", [ids.niveles]);
    if (ids.centros.length) await q("DELETE FROM centros_costo WHERE id IN (?)", [ids.centros]);
    await q("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await q("DELETE FROM proveedores WHERE id = ?", [ids.proveedor]);
    await q("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
    await q("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await q("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  describe("centros de costo (fila 5.2)", () => {
    test("los administra el Director Administrativo; el código no se repite", async () => {
      const datos = { codigo: `t7c-${s}`.slice(0, 20), nombre: "Taller de pruebas" };
      expect((await api.post("/centros-costo", datos, "compras")).status).toBe(403);
      const creado = await api.post("/centros-costo", datos, "director");
      expect(creado.status).toBe(201);
      expect(creado.body.centro.codigo).toBe(datos.codigo.toUpperCase());
      ids.centros.push(creado.body.centro.id);
      ids.taller = creado.body.centro.id;
      expect((await api.post("/centros-costo", datos, "director")).status).toBe(409);
      const [auditado] = await q(
        "SELECT accion FROM auditoria WHERE tabla = 'centros_costo' AND registro_id = ?",
        [ids.taller]
      );
      expect(auditado.accion).toBe("crear");
    });

    test("un centro inactivo no se elige en una requisición nueva", async () => {
      const r = await api.put(`/centros-costo/${ids.taller}`, { activo: false }, "director");
      expect(r.status).toBe(200);
      const activos = (await api.get("/centros-costo?activos=1")).body.centros;
      expect(activos.map((c) => c.id)).not.toContain(ids.taller);
      const req = await crearRequisicion({
        tipo: "administrativa",
        centro_costo_id: ids.taller,
        items: [{ descripcion: "Resma de papel", cantidad: 2, unidad: "und" }],
      });
      expect(req.status).toBe(400);
      expect(req.body.error).toMatch(/inactivo/);
    });
  });

  describe("tipo de requisición (fila 5.2)", () => {
    test("mantenimiento: sin proyecto, con centro; se entrega y la salida lleva el centro", async () => {
      expect(
        (
          await crearRequisicion({
            tipo: "mantenimiento",
            proyecto_id: ids.proyecto,
            centro_costo_id: ids.mto,
            items: [{ descripcion: "Filtro", cantidad: 1, unidad: "und" }],
          })
        ).status
      ).toBe(400);
      const repuesto = await crearItem({
        codigo: `REP-${s}`,
        descripcion: "Correa del compresor",
        cantidad_inicial: 10,
        costo_inicial: 5000,
      });
      const r = await crearRequisicion({
        tipo: "mantenimiento",
        centro_costo_id: ids.mto,
        procedencia: "almacen",
        items: [{ inventario_item_id: repuesto.id, cantidad: 2 }],
      });
      expect(r.status).toBe(201);
      expect(r.body.requisicion).toMatchObject({
        tipo: "mantenimiento",
        proyecto_id: null,
        centro_costo_codigo: "MTO",
      });
      const porEntregar = await api.get(
        `/inventario/por-entregar?q=${r.body.requisicion.numero_requisicion}`
      );
      expect(porEntregar.body.requisiciones[0]).toMatchObject({
        destino: "Mantenimiento",
        centro_costo_codigo: "MTO",
      });
      const entrega = await api.post(
        `/requisiciones/${r.body.requisicion.id}/entregas`,
        { items: [{ requisicion_item_id: r.body.requisicion.items[0].id, cantidad: 2 }] },
        "almacenista"
      );
      expect(entrega.status).toBe(201);
      const [salida] = await q(
        "SELECT proyecto_id, centro_costo_id FROM inventario_movimientos WHERE requisicion_item_id = ?",
        [r.body.requisicion.items[0].id]
      );
      expect(salida).toEqual({ proyecto_id: null, centro_costo_id: ids.mto });
      expect(entrega.body.cerrada).toBe(true);
    });

    test("la de proyecto no lleva centro de costo y no lo recibe al editar", async () => {
      const r = await crearRequisicion({
        proyecto_id: ids.proyecto,
        centro_costo_id: ids.mto,
        items: [{ descripcion: "Cable", cantidad: 1, unidad: "m" }],
      });
      expect(r.status).toBe(400);
      const bien = await crearRequisicion({
        proyecto_id: ids.proyecto,
        items: [{ descripcion: "Cable", cantidad: 1, unidad: "m" }],
      });
      expect(bien.status).toBe(201);
      expect(bien.body.requisicion.tipo).toBe("proyecto");
      const editar = await api.put(
        `/requisiciones/${bien.body.requisicion.id}`,
        { centro_costo_id: ids.mto },
        "solicitante"
      );
      expect(editar.status).toBe(400);
    });
  });

  describe("niveles de aprobación de OC", () => {
    test("solo el Gerente General (o el admin) los configura; el nivel desde $0 se queda", async () => {
      const nivel = { monto_desde: MONTO_ALTO, cargo: PERFILES.operaciones };
      expect((await api.post("/niveles-aprobacion", nivel, "director")).status).toBe(403);
      const creado = await api.post("/niveles-aprobacion", nivel, "gerente");
      expect(creado.status).toBe(201);
      ids.niveles.push(creado.body.nivel.id);
      expect((await api.post("/niveles-aprobacion", nivel, "gerente")).status).toBe(409);
      const niveles = (await api.get("/niveles-aprobacion")).body.niveles;
      const desdeCero = niveles.find((n) => Number(n.monto_desde) === 0);
      expect(desdeCero.cargo).toBe(PERFILES.director);
      expect((await api.del(`/niveles-aprobacion/${desdeCero.id}`, "gerente")).status).toBe(409);
      expect(
        (await api.put(`/niveles-aprobacion/${desdeCero.id}`, { monto_desde: 10 }, "gerente"))
          .status
      ).toBe(409);
    });

    test("la OC la aprueba el cargo del nivel de su total con IVA, nunca quien la creó", async () => {
      const req = await crearRequisicion({
        proyecto_id: ids.proyecto,
        items: [
          {
            descripcion: "Montaje de planta",
            cantidad: 1,
            unidad: "servicio",
            no_inventariable: true,
          },
          { descripcion: "Calibración", cantidad: 1, unidad: "servicio", no_inventariable: true },
        ],
      });
      const grande = await crearOC(req.body.requisicion, [
        {
          requisicion_item_id: req.body.requisicion.items[0].id,
          cantidad: 1,
          precio_unitario: MONTO_ALTO,
          iva_pct: 19,
        },
      ]);
      expect(grande.status).toBe(201);
      const id = grande.body.orden.id;
      const vista = async (perfil) => (await api.get(`/ordenes-compra/${id}`, perfil)).body.orden;
      expect((await vista("operaciones")).aprobacion).toMatchObject({
        nivel: { cargo: PERFILES.operaciones },
        puede_aprobar: true,
      });
      expect((await vista("director")).aprobacion.puede_aprobar).toBe(false);
      const tablero = (await api.get("/tableros/general", "operaciones")).body.tablero;
      expect(
        tablero.aprobaciones.find((a) => a.texto === "Órdenes de compra por aprobar").n
      ).toBeGreaterThanOrEqual(1);

      const director = await aprobar(id, "director");
      expect(director.status).toBe(403);
      expect(director.body.error).toContain(PERFILES.operaciones);
      expect((await aprobar(id, "operaciones")).status).toBe(200);

      // La pequeña la aprueba el nivel desde $0, pero no si la creó él mismo.
      const pequena = await crearOC(
        req.body.requisicion,
        [
          {
            requisicion_item_id: req.body.requisicion.items[1].id,
            cantidad: 1,
            precio_unitario: 1000,
          },
        ],
        "director"
      );
      expect(pequena.status).toBe(201);
      expect((await aprobar(pequena.body.orden.id, "operaciones")).status).toBe(403);
      expect((await aprobar(pequena.body.orden.id, "director")).status).toBe(403);
      expect((await aprobar(pequena.body.orden.id, "gerente")).status).toBe(200);
    });
  });

  describe("inspección al recibir (fila 5.6)", () => {
    test("almacén o Calidad marcan el ítem; Calidad no edita lo demás", async () => {
      ids.filtro = (await crearItem({ codigo: `FIL-${s}`, descripcion: "Filtro coalescente" })).id;
      const ruta = `/inventario/items/${ids.filtro}`;
      expect((await api.put(ruta, { requiere_inspeccion: true }, "compras")).status).toBe(403);
      expect((await api.put(ruta, { descripcion: "Otro" }, "sig")).status).toBe(403);
      const r = await api.put(ruta, { requiere_inspeccion: true }, "sig");
      expect(r.status).toBe(200);
      expect(r.body.item.requiere_inspeccion).toBe(true);
    });

    test("lo recibido queda en cuarentena: no está disponible pero cuenta para la OC", async () => {
      const req = await crearRequisicion({
        proyecto_id: ids.proyecto,
        items: [{ inventario_item_id: ids.filtro, cantidad: 5 }],
      });
      ids.reqFiltro = req.body.requisicion;
      const oc = await crearOC(ids.reqFiltro, [
        {
          requisicion_item_id: ids.reqFiltro.items[0].id,
          cantidad: 5,
          precio_unitario: 1000,
          descuento_pct: 10,
          iva_pct: 19,
        },
      ]);
      ids.ocFiltro = oc.body.orden;
      expect((await aprobar(ids.ocFiltro.id, "director")).status).toBe(200);
      const recepcion = await api.post(
        `/ordenes-compra/${ids.ocFiltro.id}/recepciones`,
        { items: [{ orden_compra_item_id: ids.ocFiltro.items[0].id, cantidad: 5 }] },
        "almacenista"
      );
      expect(recepcion.status).toBe(201);
      expect(recepcion.body.recepcion.lineas[0].cuarentena).toMatchObject({
        estado: "en_cuarentena",
      });
      expect(recepcion.body.orden.items[0]).toMatchObject({ recibido: 5, en_cuarentena: 5 });
      const item = (await api.get(`/inventario/items/${ids.filtro}`)).body.item;
      expect(item).toMatchObject({ en_cuarentena: 5 });
      expect(Number(item.cantidad)).toBe(0);
      const linea = (await api.get(`/requisiciones/${ids.reqFiltro.id}`)).body.requisicion.items[0];
      expect(linea).toMatchObject({ recibido: 0, en_cuarentena: 5 });
      // Ya llegó todo: no se recibe de nuevo; y no se entrega lo que está en cuarentena.
      expect(
        (
          await api.post(
            `/ordenes-compra/${ids.ocFiltro.id}/recepciones`,
            { items: [{ orden_compra_item_id: ids.ocFiltro.items[0].id, cantidad: 1 }] },
            "almacenista"
          )
        ).status
      ).toBe(409);
      expect(
        (
          await api.post(
            `/requisiciones/${ids.reqFiltro.id}/entregas`,
            { items: [{ requisicion_item_id: linea.id, cantidad: 1 }] },
            "almacenista"
          )
        ).status
      ).toBe(409);
      const [aviso] = await q(
        "SELECT enlace FROM notificaciones WHERE usuario_id = ? AND tipo = 'cuarentena'",
        [u.sig]
      );
      expect(aviso.enlace).toBe("#/almacen/cuarentena");
    });

    test("Calidad acepta una parte al neto sin IVA y rechaza el resto, que vuelve a la OC", async () => {
      const lista = await api.get(`/inventario/cuarentena?item_id=${ids.filtro}`);
      expect(lista.body.lineas).toHaveLength(1);
      const linea = lista.body.lineas[0];
      const ruta = `/inventario/cuarentena/${linea.id}/decision`;
      const decision = { cantidad_aceptada: 3, cantidad_rechazada: 2 };
      expect((await api.post(ruta, decision, "almacenista")).status).toBe(403);
      expect((await api.post(ruta, decision, "sig")).status).toBe(400);
      const r = await api.post(ruta, { ...decision, motivo_rechazo: "Empaque roto" }, "sig");
      expect(r.status).toBe(201);
      expect(r.body.linea).toMatchObject({ estado: "parcial", cantidad_aceptada: 3 });
      expect((await api.post(ruta, { ...decision, motivo_rechazo: "x" }, "sig")).status).toBe(409);

      const item = (await api.get(`/inventario/items/${ids.filtro}`)).body.item;
      expect(Number(item.cantidad)).toBe(3);
      expect(Number(item.costo_promedio)).toBe(900);
      expect(item.en_cuarentena).toBe(0);
      const orden = (await api.get(`/ordenes-compra/${ids.ocFiltro.id}`)).body.orden;
      expect(orden.items[0]).toMatchObject({ recibido: 3, en_cuarentena: 0 });
      const porRecibir = await api.get(`/inventario/por-recibir?q=${ids.ocFiltro.numero_oc}`);
      expect(porRecibir.body.ordenes).toHaveLength(1);
      const rechazadas = await api.get(
        `/inventario/cuarentena?estado=rechazada&item_id=${ids.filtro}`
      );
      expect(rechazadas.body.lineas[0]).toMatchObject({ motivo_rechazo: "Empaque roto" });
      const [auditado] = await q(
        "SELECT usuario_id FROM auditoria WHERE tabla = 'recepciones_oc_cuarentena' AND registro_id = ?",
        [linea.id]
      );
      expect(auditado.usuario_id).toBe(u.sig);
      const [aviso] = await q(
        "SELECT enlace FROM notificaciones WHERE usuario_id = ? AND tipo = 'cuarentena_rechazo'",
        [u.compras]
      );
      expect(aviso.enlace).toBe(`#/ordenes-compra/${ids.ocFiltro.id}`);
      // Lo aceptado ya se entrega.
      const entrega = await api.post(
        `/requisiciones/${ids.reqFiltro.id}/entregas`,
        { items: [{ requisicion_item_id: ids.reqFiltro.items[0].id, cantidad: 3 }] },
        "almacenista"
      );
      expect(entrega.status).toBe(201);
    });
  });
});
