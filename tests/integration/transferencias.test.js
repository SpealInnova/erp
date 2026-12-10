const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("Transferencias (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let clienteId;
  let proyectoId;
  let expedienteId;
  let token;
  const correoUsuario = `transferencias-test-${Date.now()}@speal.test`;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();

    const passwordHash = await bcrypt.hash("ClaveSegura123", 10);
    const [usuario] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, ?, 'tester', 'Gerente General', 1)",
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
      ["Cliente para Transferencias", `TR-TEST-${Date.now()}`, usuarioId]
    );
    clienteId = cliente.insertId;

    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto para Transferencias', 'prospecto', ?)`,
      [`PRY-${sufijoUnico()}`, clienteId, usuarioId]
    );
    proyectoId = proyecto.insertId;

    const [expediente] = await pool.query(
      `INSERT INTO expedientes_diseno (codigo_expediente, proyecto_id, producto_nombre, responsable_diseno_id, estado_liberacion)
       VALUES (?, ?, 'Producto de prueba', ?, 'pendiente')`,
      [`EXP-${sufijoUnico()}`, proyectoId, usuarioId]
    );
    expedienteId = expediente.insertId;

    // Fase 3b: el "recibido" lo confirma cualquiera con sesión (aquí, un cargo de almacén).
    const [receptor] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, ?, 'tester', 'Almacenista', 1)",
      ["Receptor de prueba", `receptor-${correoUsuario}`, passwordHash]
    );
    receptorId = receptor.insertId;
    tokenReceptor = jwt.sign(
      { id: receptorId, correo: `receptor-${correoUsuario}`, rol: "tester" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    // Una transferencia anterior a la 3b con un área que no está en la lista: "por revisar".
    const [porRevisar] = await pool.query(
      `INSERT INTO transferencias (expediente_id, elemento_transferido, area_receptora, responsable_id)
       VALUES (?, 'Manual de usuario', 'Logística', ?)`,
      [expedienteId, usuarioId]
    );
    porRevisarId = porRevisar.insertId;

    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [[usuarioId, receptorId]]);
    await pool.query("DELETE FROM transferencias WHERE expediente_id = ?", [expedienteId]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id = ?", [expedienteId]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [proyectoId]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [clienteId]);
    await pool.query("DELETE FROM usuarios WHERE id IN (?)", [[usuarioId, receptorId]]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });
  let transferenciaId;
  let receptorId;
  let tokenReceptor;
  let porRevisarId;

  test("rechaza crear en un expediente inexistente", async () => {
    const respuesta = await request(app)
      .post("/expedientes-diseno/999999999/transferencias")
      .set(autorizacion())
      .send({ elemento_transferido: "Planos finales", responsable_id: usuarioId });
    expect(respuesta.status).toBe(404);
  });

  test("rechaza crear con un responsable inexistente", async () => {
    const respuesta = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/transferencias`)
      .set(autorizacion())
      .send({ elemento_transferido: "Planos finales", responsable_id: 999999999 });
    expect(respuesta.status).toBe(400);
  });

  // Fase 3b: área y método de las listas del FO-ID-001; el texto libre ya no se acepta.
  test("el área y el método salen de la lista", async () => {
    const respuesta = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/transferencias`)
      .set(autorizacion())
      .send({ elemento_transferido: "Planos", area: "Producción", responsable_id: usuarioId });
    expect(respuesta.status).toBe(400);
    const metodo = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/transferencias`)
      .set(autorizacion())
      .send({ elemento_transferido: "Planos", metodo: "fax", responsable_id: usuarioId });
    expect(metodo.status).toBe(400);
  });

  test("crea una transferencia", async () => {
    const respuesta = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/transferencias`)
      .set(autorizacion())
      .send({
        elemento_transferido: "Planos finales",
        area: "produccion",
        metodo: "entrega_controlada",
        responsable_id: usuarioId,
        fecha: "2026-10-01",
        cumple: "si",
      });
    expect(respuesta.status).toBe(201);
    transferenciaId = respuesta.body.transferencia.id;
    expect(respuesta.body.transferencia).toMatchObject({
      expediente_id: expedienteId,
      area: "produccion",
      metodo: "entrega_controlada",
      area_receptora: null,
      recibido_en: null,
    });
  });

  test("lista las transferencias del expediente", async () => {
    const respuesta = await request(app)
      .get(`/expedientes-diseno/${expedienteId}/transferencias`)
      .set(autorizacion());
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.transferencias).toHaveLength(2);
  });

  test("edita la transferencia mientras el expediente sigue pendiente", async () => {
    const respuesta = await request(app)
      .put(`/expedientes-diseno/${expedienteId}/transferencias/${transferenciaId}`)
      .set(autorizacion())
      .send({ cumple: "no" });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.transferencia.cumple).toBe("no");
  });

  test("al liberar el expediente, ya no se pueden agregar transferencias", async () => {
    await request(app)
      .patch(`/expedientes-diseno/${expedienteId}/estado`)
      .set(autorizacion())
      .send({ estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" });

    const respuesta = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/transferencias`)
      .set(autorizacion())
      .send({ elemento_transferido: "Otro elemento", responsable_id: usuarioId });
    expect(respuesta.status).toBe(409);
  });

  test("liberado, la transferencia por revisar solo toma su área de la lista", async () => {
    const ruta = `/expedientes-diseno/${expedienteId}/transferencias`;
    const editar = (id, datos) => request(app).put(`${ruta}/${id}`).set(autorizacion()).send(datos);
    expect((await editar(porRevisarId, { area: "almacen", cumple: "si" })).status).toBe(409);
    expect((await editar(transferenciaId, { area: "calidad" })).status).toBe(409);
    const ligada = await editar(porRevisarId, { area: "almacen" });
    expect(ligada.status).toBe(200);
    expect(ligada.body.transferencia).toMatchObject({ area: "almacen", area_receptora: "Logística" });
  });

  test("cualquiera con sesión confirma el recibido, una sola vez, con el expediente liberado", async () => {
    const ruta = `/expedientes-diseno/${expedienteId}/transferencias/${transferenciaId}/recibido`;
    expect((await request(app).post(ruta)).status).toBe(401);
    const recibido = await request(app)
      .post(ruta)
      .set({ Authorization: `Bearer ${tokenReceptor}` });
    expect(recibido.status).toBe(200);
    expect(recibido.body.transferencia).toMatchObject({
      recibido_por: receptorId,
      recibido_por_nombre: "Receptor de prueba",
    });
    expect(recibido.body.transferencia.recibido_en).toBeTruthy();
    const otraVez = await request(app).post(ruta).set(autorizacion());
    expect(otraVez.status).toBe(409);
    expect(otraVez.body.error).toContain("Receptor de prueba");
    const [auditoria] = await pool.query(
      "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = 'transferencias' AND registro_id = ? AND usuario_id = ?",
      [transferenciaId, receptorId]
    );
    expect(Number(auditoria[0].n)).toBe(1);
  });

  test("dos confirmaciones a la vez: una queda y la otra da 409", async () => {
    const [nueva] = await pool.query(
      `INSERT INTO transferencias (expediente_id, elemento_transferido, area, responsable_id)
       VALUES (?, 'BOM', 'compras', ?)`,
      [expedienteId, usuarioId]
    );
    const ruta = `/expedientes-diseno/${expedienteId}/transferencias/${nueva.insertId}/recibido`;
    const estados = (
      await Promise.all([
        request(app).post(ruta).set(autorizacion()),
        request(app).post(ruta).set({ Authorization: `Bearer ${tokenReceptor}` }),
      ])
    )
      .map((r) => r.status)
      .sort();
    expect(estados).toEqual([200, 409]);
  });
});
