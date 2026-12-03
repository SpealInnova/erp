const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { DATOS_CLIENTE } = require("../helpers/cliente");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("CRUD de Clientes (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let token;
  const correoUsuario = `clientes-test-${Date.now()}@speal.test`;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";

    pool = crearPool();
    const passwordHash = await bcrypt.hash("ClaveSegura123", 10);
    const [resultado] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, activo) VALUES (?, ?, ?, 'tester', 1)",
      ["Usuario de prueba", correoUsuario, passwordHash]
    );
    usuarioId = resultado.insertId;
    token = jwt.sign(
      { id: usuarioId, correo: correoUsuario, rol: "tester" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [usuarioId]);
    await pool.query("DELETE FROM clientes WHERE created_by = ?", [usuarioId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [usuarioId]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });
  let clienteId;
  const numeroIdentificacion = `TEST-${Date.now()}`;

  test("rechaza la creación sin token", async () => {
    const respuesta = await request(app).post("/clientes").send({});
    expect(respuesta.status).toBe(401);
  });

  test("crea un cliente y deja un registro en auditoria", async () => {
    const respuesta = await request(app)
      .post("/clientes")
      .set(autorizacion())
      .send({
        nombre_razon_social: "Cliente de Prueba S.A.S.",
        tipo_identificacion: "NIT",
        numero_identificacion: numeroIdentificacion,
        ...DATOS_CLIENTE,
      });

    expect(respuesta.status).toBe(201);
    expect(respuesta.body.cliente.id).toBeDefined();
    clienteId = respuesta.body.cliente.id;

    const [filas] = await pool.query(
      "SELECT * FROM auditoria WHERE tabla = 'clientes' AND registro_id = ? AND accion = 'crear'",
      [clienteId]
    );
    expect(filas.length).toBe(1);
    expect(filas[0].usuario_id).toBe(usuarioId);
  });

  test("rechaza un segundo cliente con el mismo número de identificación", async () => {
    const respuesta = await request(app)
      .post("/clientes")
      .set(autorizacion())
      .send({
        nombre_razon_social: "Otro Cliente",
        tipo_identificacion: "NIT",
        numero_identificacion: numeroIdentificacion,
        ...DATOS_CLIENTE,
      });
    expect(respuesta.status).toBe(409);
  });

  test.each(Object.keys(DATOS_CLIENTE))("no crea un cliente sin %s", async (campo) => {
    const datos = {
      nombre_razon_social: "Cliente incompleto",
      tipo_identificacion: "NIT",
      numero_identificacion: `${numeroIdentificacion}-${campo}`,
      ...DATOS_CLIENTE,
    };
    for (const valor of [undefined, "", "   "]) {
      const respuesta = await request(app)
        .post("/clientes")
        .set(autorizacion())
        .send({ ...datos, [campo]: valor });
      expect(respuesta.status).toBe(400);
      expect(respuesta.body.detalles.map((d) => d.path[0])).toContain(campo);
    }
    const [filas] = await pool.query("SELECT id FROM clientes WHERE numero_identificacion = ?", [
      datos.numero_identificacion,
    ]);
    expect(filas).toHaveLength(0);
  });

  test("un cliente viejo se completa por partes, dice qué le falta y no se vacía", async () => {
    const numero = `${numeroIdentificacion}-viejo`;
    const [creado] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente viejo', 'NIT', ?, ?)`,
      [numero, usuarioId]
    );
    const id = creado.insertId;
    const editar = (datos) =>
      request(app).put(`/clientes/${id}`).set(autorizacion()).send(datos);
    const faltantes = async () =>
      (
        await request(app).get(`/clientes/${id}`).set(autorizacion())
      ).body.cliente.faltantes.map((f) => f.campo);
    const enFiltro = async () => {
      const r = await request(app)
        .get("/clientes")
        .query({ q: numero, faltantes: "1" })
        .set(autorizacion());
      expect(r.status).toBe(200);
      return r.body.clientes.map((c) => c.id);
    };

    expect(await faltantes()).toEqual(Object.keys(DATOS_CLIENTE));
    expect(await enFiltro()).toEqual([id]);

    expect((await editar({ ciudad: "Cali" })).status).toBe(200);
    expect(await faltantes()).not.toContain("ciudad");
    expect((await editar({ ciudad: "" })).status).toBe(400);
    expect((await editar({ ciudad: "  " })).status).toBe(400);
    expect((await editar({ contacto_email: "no-es-correo" })).status).toBe(400);

    expect((await editar(DATOS_CLIENTE)).status).toBe(200);
    expect(await faltantes()).toEqual([]);
    expect(await enFiltro()).toEqual([]);

    // los datos calculados no llegan a la auditoría
    const [auditados] = await pool.query(
      "SELECT datos_nuevos FROM auditoria WHERE tabla = 'clientes' AND registro_id = ?",
      [id]
    );
    expect(auditados.length).toBeGreaterThan(0);
    auditados.forEach((a) => expect(JSON.stringify(a)).not.toContain("faltantes"));
  });

  test("la lista trae cotizaciones abiertas, proyectos activos y valor aceptado", async () => {
    const cotizacion = async (estado, valor) => {
      const [r] = await pool.query(
        `INSERT INTO cotizaciones (numero_cotizacion, cliente_id, asesor_comercial_id, estado)
         VALUES (?, ?, ?, ?)`,
        [`C${clienteId}-${estado}`, clienteId, usuarioId, estado]
      );
      await pool.query(
        `INSERT INTO cotizacion_items (cotizacion_id, descripcion, cantidad, valor_unitario, descuento_porcentaje, iva_porcentaje)
         VALUES (?, 'Equipo', 2, ?, 10, 19)`,
        [r.insertId, valor]
      );
      return r.insertId;
    };
    const cotizaciones = [
      await cotizacion("borrador", 100),
      await cotizacion("enviada", 100),
      await cotizacion("aceptada", 1000),
      await cotizacion("rechazada", 5000),
    ];
    const proyecto = async (estado) =>
      pool.query(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
         VALUES (?, ?, 'Proyecto', ?, ?)`,
        [`P${clienteId}-${estado}`, clienteId, estado, usuarioId]
      );
    await proyecto("planeacion");
    await proyecto("cerrado");

    const r = await request(app)
      .get("/clientes")
      .query({ q: numeroIdentificacion })
      .set(autorizacion());
    const fila = r.body.clientes.find((c) => c.id === clienteId);
    expect(fila).toMatchObject({
      cotizaciones_abiertas: 2,
      proyectos_activos: 1,
      valor_aceptado: 2 * 1000 * 0.9 * 1.19,
      faltantes: [],
    });

    // y las listas de cotizaciones y proyectos se filtran por cliente
    const suyas = await request(app)
      .get("/cotizaciones")
      .query({ cliente_id: clienteId })
      .set(autorizacion());
    expect(suyas.body.cotizaciones.map((c) => c.id).sort()).toEqual([...cotizaciones].sort());
    const proyectos = await request(app)
      .get("/proyectos")
      .query({ cliente_id: clienteId })
      .set(autorizacion());
    expect(proyectos.body.total).toBe(2);

    await pool.query("DELETE FROM cotizacion_items WHERE cotizacion_id IN (?)", [cotizaciones]);
    await pool.query("DELETE FROM cotizaciones WHERE id IN (?)", [cotizaciones]);
    await pool.query("DELETE FROM proyectos WHERE cliente_id = ?", [clienteId]);
  });

  test("obtiene el cliente por id", async () => {
    const respuesta = await request(app).get(`/clientes/${clienteId}`).set(autorizacion());
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cliente.numero_identificacion).toBe(numeroIdentificacion);
  });

  test("lista clientes e incluye el creado", async () => {
    // buscándolo: otra suite en paralelo puede llenar la primera página
    const respuesta = await request(app)
      .get("/clientes")
      .query({ q: numeroIdentificacion })
      .set(autorizacion());
    expect(respuesta.status).toBe(200);
    const encontrado = respuesta.body.clientes.find((c) => c.id === clienteId);
    expect(encontrado).toBeDefined();
  });

  test("actualiza el cliente y deja un registro en auditoria", async () => {
    const respuesta = await request(app)
      .put(`/clientes/${clienteId}`)
      .set(autorizacion())
      .send({ ciudad: "Medellín" });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cliente.ciudad).toBe("Medellín");

    const [filas] = await pool.query(
      "SELECT * FROM auditoria WHERE tabla = 'clientes' AND registro_id = ? AND accion = 'actualizar'",
      [clienteId]
    );
    expect(filas.length).toBe(1);
  });

  test("elimina (soft-delete) el cliente y ya no aparece en el listado", async () => {
    const respuesta = await request(app).delete(`/clientes/${clienteId}`).set(autorizacion());
    expect(respuesta.status).toBe(204);

    const obtener = await request(app).get(`/clientes/${clienteId}`).set(autorizacion());
    expect(obtener.status).toBe(404);

    const [filas] = await pool.query(
      "SELECT * FROM auditoria WHERE tabla = 'clientes' AND registro_id = ? AND accion = 'eliminar'",
      [clienteId]
    );
    expect(filas.length).toBe(1);
  });
});
