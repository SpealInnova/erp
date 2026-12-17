const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { DATOS_CLIENTE } = require("../helpers/cliente");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("CRUD de Cotizaciones (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let clienteId;
  let token;
  const correoUsuario = `cotizaciones-test-${Date.now()}@speal.test`;
  const anioActual = new Date().getFullYear();

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";

    pool = crearPool();

    const passwordHash = await bcrypt.hash("ClaveSegura123", 10);
    const [usuario] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, activo) VALUES (?, ?, ?, 'tester', 1)",
      ["Usuario de prueba", correoUsuario, passwordHash]
    );
    usuarioId = usuario.insertId;
    token = jwt.sign(
      { id: usuarioId, correo: correoUsuario, rol: "tester" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const [cliente] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES (?, 'NIT', ?, ?)`,
      ["Cliente para Cotizaciones", `COT-TEST-${Date.now()}`, usuarioId]
    );
    clienteId = cliente.insertId;

    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [usuarioId]);
    await pool.query(
      "DELETE FROM cotizacion_items WHERE cotizacion_id IN (SELECT id FROM cotizaciones WHERE asesor_comercial_id = ?)",
      [usuarioId]
    );
    await pool.query("DELETE FROM cotizaciones WHERE asesor_comercial_id = ?", [usuarioId]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [clienteId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [usuarioId]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });
  let cotizacionId;

  test("rechaza crear sin items", async () => {
    const respuesta = await request(app)
      .post("/cotizaciones")
      .set(autorizacion())
      .send({ cliente_id: clienteId, asesor_comercial_id: usuarioId, items: [] });
    expect(respuesta.status).toBe(400);
  });

  test("crea una cotización con items y le asigna un número con el formato correcto", async () => {
    const respuesta = await request(app)
      .post("/cotizaciones")
      .set(autorizacion())
      .send({
        cliente_id: clienteId,
        asesor_comercial_id: usuarioId,
        items: [
          { descripcion: "Equipo HidroSpeal 500L", cantidad: 1, valor_unitario: 15000000 },
          { descripcion: "Instalación", cantidad: 1, valor_unitario: 1500000, iva_porcentaje: 19 },
        ],
      });

    expect(respuesta.status).toBe(201);
    cotizacionId = respuesta.body.cotizacion.id;
    expect(respuesta.body.cotizacion.numero_cotizacion).toMatch(
      new RegExp(`^COT-${anioActual}-\\d{3}$`)
    );
    expect(respuesta.body.cotizacion.estado).toBe("borrador");
    expect(respuesta.body.cotizacion.items).toHaveLength(2);
  });

  test("edita la cotización mientras está en borrador", async () => {
    const respuesta = await request(app)
      .put(`/cotizaciones/${cotizacionId}`)
      .set(autorizacion())
      .send({
        items: [{ descripcion: "Equipo HidroSpeal 1000L", cantidad: 1, valor_unitario: 20000000 }],
      });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cotizacion.items).toHaveLength(1);
    expect(respuesta.body.cotizacion.items[0].descripcion).toBe("Equipo HidroSpeal 1000L");
  });

  test("rechaza un salto de estado inválido (borrador -> enviada)", async () => {
    const respuesta = await request(app)
      .patch(`/cotizaciones/${cotizacionId}/estado`)
      .set(autorizacion())
      .send({ estado: "enviada" });
    expect(respuesta.status).toBe(409);
  });

  test("avanza borrador -> revisión", async () => {
    const respuesta = await request(app)
      .patch(`/cotizaciones/${cotizacionId}/estado`)
      .set(autorizacion())
      .send({ estado: "revision" });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cotizacion.estado).toBe("revision");
  });

  test("ya no se puede editar fuera de borrador", async () => {
    const respuesta = await request(app)
      .put(`/cotizaciones/${cotizacionId}`)
      .set(autorizacion())
      .send({ fecha_validez: "2026-12-31" });
    expect(respuesta.status).toBe(409);
  });

  test("no pasa a Enviada mientras falten datos obligatorios, y dice cuáles", async () => {
    const [aprobador] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES ('Aprueba', ?, 'x', 'tester', 'Gerente Comercial', 1)",
      [`aprueba-${correoUsuario}`]
    );
    const tokenAprueba = jwt.sign(
      { id: aprobador.insertId, correo: `aprueba-${correoUsuario}`, rol: "tester" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const creada = await request(app)
      .post("/cotizaciones")
      .set(autorizacion())
      .send({
        cliente_id: clienteId,
        asesor_comercial_id: usuarioId,
        // Fase 7d: con costo en cada ítem (pasar a aprobación lo pide)
        items: [
          { descripcion: "Equipo", cantidad: 1, valor_unitario: 1000, costo_unitario: 600 },
          { descripcion: "Visita", cantidad: 1, valor_unitario: 0, costo_unitario: 0 },
          {
            descripcion: "Cortesía",
            cantidad: 1,
            valor_unitario: 500,
            costo_unitario: 200,
            descuento_porcentaje: 100,
          },
        ],
      });
    const { id, numero_cotizacion: numero } = creada.body.cotizacion;
    const cambiar = (estado, quien = tokenAprueba) =>
      request(app)
        .patch(`/cotizaciones/${id}/estado`)
        .set({ Authorization: `Bearer ${quien}` })
        .send({ estado });
    const enLista = async (filtros) => {
      const r = await request(app)
        .get("/cotizaciones")
        .query({ q: numero, ...filtros })
        .set(autorizacion());
      expect(r.status).toBe(200);
      return r.body.cotizaciones[0];
    };
    const esperados = ["fecha_validez", "items", ...Object.keys(DATOS_CLIENTE)];

    // los pasos previos no se bloquean
    expect((await cambiar("revision")).status).toBe(200);
    expect((await cambiar("aprobacion")).status).toBe(200);

    // el permiso se valida antes: quien no aprueba no llega a ver los faltantes
    expect((await cambiar("enviada", token)).status).toBe(403);
    const bloqueada = await cambiar("enviada");
    expect(bloqueada.status).toBe(409);
    expect(bloqueada.body.faltantes.map((f) => f.campo)).toEqual(esperados);
    expect(bloqueada.body.error).toContain("Fecha de validez, 1 ítem en $0; del cliente: País");
    bloqueada.body.faltantes.forEach((f) => expect(f.efecto && f.afecta.length).toBeTruthy());

    const detalle = await request(app).get(`/cotizaciones/${id}`).set(autorizacion());
    expect(detalle.body.cotizacion.estado).toBe("aprobacion");
    expect(detalle.body.cotizacion.faltantes.map((f) => f.campo)).toEqual(esperados);
    const fila = await enLista({ faltantes: "1" });
    expect(fila).toMatchObject({ id, items_total: 3, items_en_cero: 1 });
    expect(fila.valor).toBeCloseTo(1190, 2);
    expect(fila).not.toHaveProperty("cliente");

    // se completa: cliente en su ficha; validez e ítems, devuelta a borrador
    await pool.query("UPDATE clientes SET ? WHERE id = ?", [DATOS_CLIENTE, clienteId]);
    expect((await cambiar("borrador")).status).toBe(200);
    const corregida = await request(app)
      .put(`/cotizaciones/${id}`)
      .set(autorizacion())
      .send({
        fecha_validez: "2099-12-31",
        items: [
          { descripcion: "Equipo", cantidad: 1, valor_unitario: 1000, costo_unitario: 600 },
          {
            descripcion: "Cortesía",
            cantidad: 1,
            valor_unitario: 500,
            costo_unitario: 200,
            descuento_porcentaje: 100,
          },
        ],
      });
    expect(corregida.status).toBe(200);
    expect(await enLista({ faltantes: "1" })).toBeUndefined();
    expect((await enLista({})).faltantes).toEqual([]);
    for (const estado of ["revision", "aprobacion", "enviada"]) {
      expect((await cambiar(estado)).status).toBe(200);
    }

    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [aprobador.insertId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [aprobador.insertId]);
  });

  test("elimina (soft-delete) la cotización", async () => {
    const respuesta = await request(app)
      .delete(`/cotizaciones/${cotizacionId}`)
      .set(autorizacion());
    expect(respuesta.status).toBe(204);

    const obtener = await request(app)
      .get(`/cotizaciones/${cotizacionId}`)
      .set(autorizacion());
    expect(obtener.status).toBe(404);
  });
});
