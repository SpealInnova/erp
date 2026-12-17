const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Almacén (Fase 2a): kardex, costo promedio, permisos por cargo, préstamos,
// aviso de stock mínimo y requisición de reposición sin proyecto.
describirSiHayBD("Almacén (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const u = {};
  const tokens = {};
  const ids = { items: [] };

  const PERFILES = {
    almacenista: "Coordinador de Almacén / Almacenista",
    gases: "Coordinador de Inventarios de gases",
    compras: "Coordinador de Compras",
    tecnico: "Técnico Mantenimiento y Ensamble",
  };

  const como = (perfil) => ({ Authorization: `Bearer ${tokens[perfil]}` });
  const codigo = (base) => `${base}-${sufijo}`;

  async function crearItem(datos, perfil = "almacenista") {
    const r = await request(app)
      .post("/inventario/items")
      .set(como(perfil))
      .send({ tipo: "material", unidad: "und", descripcion: "Ítem de prueba", ...datos });
    if (r.status === 201) ids.items.push(r.body.item.id);
    return r;
  }

  const mover = (itemId, datos, perfil = "almacenista") =>
    request(app).post(`/inventario/items/${itemId}/movimientos`).set(como(perfil)).send(datos);

  const itemDe = async (id) =>
    (await request(app).get(`/inventario/items/${id}`).set(como("tecnico"))).body.item;

  async function avisosDe(usuarioId, itemId) {
    const [filas] = await pool.query(
      "SELECT mensaje, enlace FROM notificaciones WHERE usuario_id = ? AND tipo = 'stock_minimo' AND enlace LIKE ?",
      [usuarioId, `%item=${itemId}`]
    );
    return filas;
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    const q = (sql, p) => pool.query(sql, p).then(([r]) => r);
    for (const [clave, cargo] of Object.entries(PERFILES)) {
      const correo = `inventario-${clave}-${sufijo}@speal.test`;
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`Inventario ${clave} ${sufijo}`, correo, cargo]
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
        [`Cliente Inventario ${sufijo}`, `INV-${sufijo}`, u.almacenista]
      )
    ).insertId;
    const proyecto = async (codigoPry, estado) =>
      (
        await q(
          `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
           VALUES (?, ?, ?, ?, ?)`,
          [codigoPry, ids.cliente, `Proyecto ${codigoPry}`, estado, u.almacenista]
        )
      ).insertId;
    ids.proyecto = await proyecto(`INV-${sufijo}`, "planeacion");
    ids.proyectoCerrado = await proyecto(`INVC-${sufijo}`, "cerrado");
    app = crearApp();
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    if (ids.items.length) {
      await pool.query(
        "UPDATE inventario_movimientos SET prestamo_id = NULL WHERE item_id IN (?)",
        [ids.items]
      );
      await pool.query("DELETE FROM inventario_movimientos WHERE item_id IN (?)", [ids.items]);
      await pool.query("DELETE FROM inventario_items WHERE id IN (?)", [ids.items]);
    }
    await pool.query(
      "DELETE FROM requisicion_items WHERE requisicion_id IN (SELECT id FROM requisiciones WHERE solicitante_id IN (?))",
      [usuarios]
    );
    await pool.query("DELETE FROM requisiciones WHERE solicitante_id IN (?)", [usuarios]);
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?, ?)", [
      ids.proyecto,
      ids.proyectoCerrado,
    ]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  test("consultar exige sesión; registrar exige un cargo de almacén", async () => {
    expect((await request(app).get("/inventario/items")).status).toBe(401);
    expect((await request(app).get("/inventario/items").set(como("tecnico"))).status).toBe(200);

    const r = await crearItem({ codigo: codigo("TEC") }, "tecnico");
    expect(r.status).toBe(403);
    expect(r.body.error).toContain("Coordinador de Almacén / Almacenista");
  });

  test("el Coordinador de Inventarios de gases solo registra gases", async () => {
    expect((await crearItem({ codigo: codigo("GM") }, "gases")).status).toBe(403);
    const gas = await crearItem(
      { codigo: codigo("GAS"), tipo: "gas", unidad: "cilindro", cantidad_inicial: 4 },
      "gases"
    );
    expect(gas.status).toBe(201);
    expect(gas.body.item.cantidad).toBe("4.00");
    expect(
      (
        await mover(
          gas.body.item.id,
          { tipo: "salida", cantidad: 1, observaciones: "Uso interno" },
          "gases"
        )
      ).status
    ).toBe(201);

    const material = await crearItem({ codigo: codigo("MAT-G") });
    expect(
      (await mover(material.body.item.id, { tipo: "entrada", cantidad: 1 }, "gases")).status
    ).toBe(403);
  });

  test("kardex: entrada inicial, promedio ponderado, salida al proyecto y su consumido", async () => {
    const r = await crearItem({
      codigo: codigo("CABLE"),
      descripcion: "Cable 12 AWG",
      unidad: "m",
      cantidad_inicial: 10,
      costo_inicial: 100,
      stock_minimo: 2,
      area: "ALMACEN 1 PISO",
      bloque: "BLOQUE A1",
      nivel: "NIVEL 2",
    });
    expect(r.status).toBe(201);
    const id = r.body.item.id;
    expect(r.body.item).toMatchObject({ cantidad: "10.00", costo_promedio: "100.00" });
    expect(r.body.item.estado_stock.clave).toBe("ok");

    const entrada = await mover(id, { tipo: "entrada", cantidad: 10, costo_unitario: 200 });
    expect(entrada.status).toBe(201);
    expect(entrada.body.item).toMatchObject({ cantidad: "20.00", costo_promedio: "150.00" });

    const salida = await mover(id, {
      tipo: "salida",
      cantidad: 4,
      proyecto_id: ids.proyecto,
      entregado_a_id: u.tecnico,
    });
    expect(salida.status).toBe(201);
    expect(salida.body.movimiento).toMatchObject({
      tipo: "salida",
      cantidad: "4.00",
      costo_unitario: "150.00",
      saldo: "16.00",
      codigo_pry: `INV-${sufijo}`,
      persona: `Inventario tecnico ${sufijo}`,
    });

    // lo que el proyecto devuelve resta de su consumido
    expect(
      (await mover(id, { tipo: "entrada", cantidad: 1, proyecto_id: ids.proyecto })).status
    ).toBe(201);
    const proyecto = await request(app).get(`/proyectos/${ids.proyecto}`).set(como("tecnico"));
    expect(proyecto.body.proyecto.consumido_almacen).toBe(450);

    const kardex = await request(app)
      .get(`/inventario/movimientos?item_id=${id}`)
      .set(como("tecnico"));
    expect(kardex.body.total).toBe(4);
    expect(kardex.body.movimientos.map((m) => m.tipo)).toEqual([
      "entrada",
      "salida",
      "entrada",
      "entrada",
    ]);
    expect(kardex.body.movimientos[3].observaciones).toBe("Entrada inicial");

    const [auditoria] = await pool.query(
      `SELECT tabla, accion FROM auditoria
       WHERE (tabla = 'inventario_items' AND registro_id = ?)
          OR (tabla = 'inventario_movimientos' AND registro_id = ?)`,
      [id, salida.body.movimiento.id]
    );
    expect(auditoria).toEqual(
      expect.arrayContaining([
        { tabla: "inventario_items", accion: "crear" },
        { tabla: "inventario_movimientos", accion: "crear" },
      ])
    );
  });

  test("salidas inválidas: sin stock, a un proyecto cerrado o sin proyecto ni motivo", async () => {
    const id = (await crearItem({ codigo: codigo("TORN"), cantidad_inicial: 3 })).body.item.id;
    const sinStock = await mover(id, { tipo: "salida", cantidad: 4, observaciones: "x" });
    expect(sinStock.status).toBe(409);
    expect(sinStock.body.error).toContain("hay 3 und");

    const cerrado = await mover(id, {
      tipo: "salida",
      cantidad: 1,
      proyecto_id: ids.proyectoCerrado,
    });
    expect(cerrado.status).toBe(400);
    expect(cerrado.body.error).toContain("elige un proyecto activo");

    expect((await mover(id, { tipo: "salida", cantidad: 1 })).status).toBe(400);
    expect((await mover(id, { tipo: "ajuste", cantidad: -1 })).status).toBe(400); // sin motivo
    expect((await mover(id, { tipo: "prestamo", cantidad: 1, entregado_a: "Ana" })).status).toBe(
      400
    );
    expect((await itemDe(id)).cantidad).toBe("3.00");
  });

  test("dos salidas a la vez no dejan el stock en negativo", async () => {
    const id = (await crearItem({ codigo: codigo("CONC"), cantidad_inicial: 10 })).body.item.id;
    const salida = { tipo: "salida", cantidad: 6, observaciones: "Consumo interno" };
    const respuestas = await Promise.all([mover(id, salida), mover(id, salida)]);
    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await itemDe(id)).cantidad).toBe("4.00");
  });

  test("al cruzar el stock mínimo avisa una sola vez a almacén y compras", async () => {
    const id = (await crearItem({ codigo: codigo("MIN"), cantidad_inicial: 7, stock_minimo: 5 }))
      .body.item.id;
    await mover(id, { tipo: "salida", cantidad: 2, observaciones: "Consumo" }); // 7 → 5
    const avisos = await avisosDe(u.almacenista, id);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].enlace).toBe(`#/requisiciones/nuevo?reposicion=1&item=${id}`);
    expect(avisos[0].mensaje).toContain("quedó en 5 und (mínimo 5 und)");
    expect(await avisosDe(u.compras, id)).toHaveLength(1);
    expect(await avisosDe(u.tecnico, id)).toHaveLength(0);
    expect(await avisosDe(u.gases, id)).toHaveLength(0);

    await mover(id, { tipo: "salida", cantidad: 1, observaciones: "Consumo" }); // ya estaba
    expect(await avisosDe(u.almacenista, id)).toHaveLength(1);

    const item = await itemDe(id);
    expect(item.estado_stock).toEqual({ clave: "solicitar", texto: "Solicitar material" });
    expect(item.cantidad_sugerida).toBe(6);
    const lista = await request(app)
      .get(`/inventario/items?por_solicitar=1&q=${codigo("MIN")}`)
      .set(como("tecnico"));
    expect(lista.body.items.map((i) => i.id)).toEqual([id]);
    expect(lista.body.por_solicitar).toBeGreaterThanOrEqual(1);
  });

  test("préstamo de herramienta, préstamos abiertos y devolución parcial", async () => {
    const id = (
      await crearItem({ codigo: codigo("TALADRO"), tipo: "herramienta", cantidad_inicial: 2 })
    ).body.item.id;
    const prestamo = await mover(id, {
      tipo: "prestamo",
      cantidad: 2,
      entregado_a: "Contratista externo",
      proyecto_id: ids.proyecto,
      devolucion_prevista: "2020-01-15",
    });
    expect(prestamo.status).toBe(201);
    expect(prestamo.body.item).toMatchObject({ cantidad: "0.00", prestada: "2.00" });
    const prestamoId = prestamo.body.movimiento.id;

    const vencidos = await request(app)
      .get(`/inventario/prestamos?vencidos=1&q=${codigo("TALADRO")}`)
      .set(como("tecnico"));
    expect(vencidos.body.prestamos).toHaveLength(1);
    expect(vencidos.body.prestamos[0]).toMatchObject({ pendiente: "2.00", vencido: 1 });

    const parcial = await mover(id, { tipo: "devolucion", cantidad: 1, prestamo_id: prestamoId });
    expect(parcial.status).toBe(201);
    expect(parcial.body.movimiento).toMatchObject({
      proyecto_id: ids.proyecto,
      persona: "Contratista externo",
    });
    const demas = await mover(id, { tipo: "devolucion", cantidad: 2, prestamo_id: prestamoId });
    expect(demas.status).toBe(409);
    expect(demas.body.error).toContain("falta devolver 1 und");

    expect(
      (await mover(id, { tipo: "devolucion", cantidad: 1, prestamo_id: prestamoId })).status
    ).toBe(201);
    expect(await itemDe(id)).toMatchObject({ cantidad: "2.00", prestada: "0.00" });
    const abiertos = await request(app)
      .get(`/inventario/prestamos?q=${codigo("TALADRO")}`)
      .set(como("tecnico"));
    expect(abiertos.body.total).toBe(0);
    // prestar no suma al consumido del proyecto
    const proyecto = await request(app).get(`/proyectos/${ids.proyecto}`).set(como("tecnico"));
    expect(proyecto.body.proyecto.consumido_almacen).toBe(450);
  });

  test("editar no toca la cantidad; eliminar solo con stock y préstamos en cero", async () => {
    const id = (await crearItem({ codigo: codigo("EDIT"), cantidad_inicial: 2 })).body.item.id;
    const cambio = await request(app)
      .put(`/inventario/items/${id}`)
      .set(como("almacenista"))
      .send({ marca: "Marca X", bloque: "BLOQUE E5", stock_minimo: null });
    expect(cambio.status).toBe(200);
    expect(cambio.body.item).toMatchObject({
      marca: "Marca X",
      bloque: "BLOQUE E5",
      cantidad: "2.00",
    });
    const cantidad = await request(app)
      .put(`/inventario/items/${id}`)
      .set(como("almacenista"))
      .send({ cantidad: 50 });
    expect(cantidad.status).toBe(400);
    const bloque = await request(app)
      .put(`/inventario/items/${id}`)
      .set(como("almacenista"))
      .send({ bloque: "BLOQUE Z9" });
    expect(bloque.status).toBe(400);

    expect((await crearItem({ codigo: codigo("EDIT") })).status).toBe(409);
    expect(
      (await request(app).delete(`/inventario/items/${id}`).set(como("almacenista"))).status
    ).toBe(409);
    await mover(id, { tipo: "ajuste", cantidad: -2, observaciones: "Conteo físico" });
    expect(
      (await request(app).delete(`/inventario/items/${id}`).set(como("almacenista"))).status
    ).toBe(204);
    expect((await request(app).get(`/inventario/items/${id}`).set(como("tecnico"))).status).toBe(
      404
    );
  });

  test("requisición de reposición: sin proyecto, solo si se marca y con centro de costo", async () => {
    const [[alm]] = await pool.query("SELECT id FROM centros_costo WHERE codigo = 'ALM'");
    const base = {
      procedencia: "nacional",
      items: [{ descripcion: "Cable 12 AWG", cantidad: 10, unidad: "m" }],
    };
    const sinMarcar = await request(app)
      .post("/requisiciones")
      .set(como("compras"))
      .send({ ...base, numero_requisicion: `REQ-REP0-${sufijo}` });
    expect(sinMarcar.status).toBe(400);

    const ambas = await request(app)
      .post("/requisiciones")
      .set(como("compras"))
      .send({
        ...base,
        numero_requisicion: `REQ-REP1-${sufijo}`,
        reposicion: true,
        proyecto_id: ids.proyecto,
        centro_costo_id: alm.id,
      });
    expect(ambas.status).toBe(400);

    // Fase 7c: sin proyecto, el centro de costo es obligatorio.
    const sinCentro = await request(app)
      .post("/requisiciones")
      .set(como("compras"))
      .send({ ...base, numero_requisicion: `REQ-REP2-${sufijo}`, reposicion: true });
    expect(sinCentro.status).toBe(400);

    const reposicion = await request(app)
      .post("/requisiciones")
      .set(como("compras"))
      .send({
        ...base,
        numero_requisicion: `REQ-REP-${sufijo}`,
        reposicion: true,
        centro_costo_id: alm.id,
      });
    expect(reposicion.status).toBe(201);
    expect(reposicion.body.requisicion).toMatchObject({
      proyecto_id: null,
      tipo: "reposicion",
      centro_costo_codigo: "ALM",
    });

    const lista = await request(app).get(`/requisiciones?q=REQ-REP-${sufijo}`).set(como("compras"));
    expect(lista.body.requisiciones).toHaveLength(1);
  });
});
