const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("Verificaciones (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let clienteId;
  let proyectoId;
  let expedienteId;
  let otroExpedienteId;
  let requisitoId;
  let requisitoPresionId;
  let requisitoAjenoId;
  let porRevisarId;
  let token;
  const correoUsuario = `verificaciones-test-${Date.now()}@speal.test`;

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
      ["Cliente para Verificaciones", `VE-TEST-${Date.now()}`, usuarioId]
    );
    clienteId = cliente.insertId;

    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto para Verificaciones', 'prospecto', ?)`,
      [`PRY-${sufijoUnico()}`, clienteId, usuarioId]
    );
    proyectoId = proyecto.insertId;

    const [expediente] = await pool.query(
      `INSERT INTO expedientes_diseno (codigo_expediente, proyecto_id, producto_nombre, responsable_diseno_id, estado_liberacion)
       VALUES (?, ?, 'Producto de prueba', ?, 'pendiente')`,
      [`EXP-${sufijoUnico()}`, proyectoId, usuarioId]
    );
    expedienteId = expediente.insertId;
    const [otro] = await pool.query(
      `INSERT INTO expedientes_diseno (codigo_expediente, proyecto_id, producto_nombre, responsable_diseno_id, estado_liberacion)
       VALUES (?, ?, 'Otro producto', ?, 'pendiente')`,
      [`EXP-${sufijoUnico()}`, proyectoId, usuarioId]
    );
    otroExpedienteId = otro.insertId;
    const requisito = async (expediente, nombre) =>
      (
        await pool.query(
          "INSERT INTO requisitos_entrada (expediente_id, requisito) VALUES (?, ?)",
          [expediente, nombre]
        )
      )[0].insertId;
    requisitoId = await requisito(expedienteId, "Caudal mínimo");
    requisitoPresionId = await requisito(expedienteId, "Presión de salida");
    requisitoAjenoId = await requisito(otroExpedienteId, "Caudal mínimo");
    // Una verificación anterior a la 3b cuyo nombre no coincidió: queda "por revisar".
    const [porRevisar] = await pool.query(
      `INSERT INTO verificaciones (expediente_id, requisito_verificado, resultado)
       VALUES (?, 'Presion salida (escrito a mano)', 'conforme')`,
      [expedienteId]
    );
    porRevisarId = porRevisar.insertId;

    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [usuarioId]);
    await pool.query("DELETE FROM verificaciones WHERE expediente_id IN (?)", [
      [expedienteId, otroExpedienteId],
    ]);
    await pool.query("DELETE FROM requisitos_entrada WHERE expediente_id IN (?)", [
      [expedienteId, otroExpedienteId],
    ]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [
      [expedienteId, otroExpedienteId],
    ]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [proyectoId]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [clienteId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [usuarioId]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });
  let verificacionId;

  const crear = (datos) =>
    request(app)
      .post(`/expedientes-diseno/${expedienteId}/verificaciones`)
      .set(autorizacion())
      .send(datos);

  test("rechaza crear en un expediente inexistente", async () => {
    const respuesta = await request(app)
      .post("/expedientes-diseno/999999999/verificaciones")
      .set(autorizacion())
      .send({ requisito_id: requisitoId });
    expect(respuesta.status).toBe(404);
  });

  // Fase 3b: el requisito se elige de la lista (por id), ya no se escribe.
  test("exige el requisito, y que sea de este expediente", async () => {
    expect((await crear({ requisito_verificado: "Caudal mínimo" })).status).toBe(400);
    const ajeno = await crear({ requisito_id: requisitoAjenoId });
    expect(ajeno.status).toBe(400);
    expect(ajeno.body.error).toContain("requisito de entrada de este expediente");
    expect((await crear({ requisito_id: 999999999 })).status).toBe(400);
  });

  test("crea una verificación ligada a su requisito, con su nombre", async () => {
    const respuesta = await crear({
      requisito_id: requisitoId,
      requisito_verificado: "Otro nombre que se ignora",
      metodo: "Medición directa",
      criterio: ">= 500 L/h",
      resultado: "Cumple",
    });
    expect(respuesta.status).toBe(201);
    verificacionId = respuesta.body.verificacion.id;
    expect(respuesta.body.verificacion).toMatchObject({
      expediente_id: expedienteId,
      requisito_id: requisitoId,
      requisito_verificado: "Caudal mínimo",
    });
    const [auditoria] = await pool.query(
      "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = 'verificaciones' AND registro_id = ? AND accion = 'crear'",
      [verificacionId]
    );
    expect(Number(auditoria[0].n)).toBe(1);
  });

  test("lista las verificaciones del expediente", async () => {
    const respuesta = await request(app)
      .get(`/expedientes-diseno/${expedienteId}/verificaciones`)
      .set(autorizacion());
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.verificaciones).toHaveLength(2);
  });

  test("edita la verificación mientras el expediente sigue pendiente", async () => {
    const respuesta = await request(app)
      .put(`/expedientes-diseno/${expedienteId}/verificaciones/${verificacionId}`)
      .set(autorizacion())
      .send({ resultado: "No cumple" });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.verificacion.resultado).toBe("No cumple");
  });

  test("al liberar el expediente, ya no se pueden agregar verificaciones", async () => {
    await request(app)
      .patch(`/expedientes-diseno/${expedienteId}/estado`)
      .set(autorizacion())
      .send({ estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" });

    const respuesta = await crear({ requisito_id: requisitoPresionId });
    expect(respuesta.status).toBe(409);
  });

  // Ya liberado, una verificación "por revisar" (sin requisito) solo se liga a uno de la
  // lista; lo demás no se edita.
  test("liberado, la verificación por revisar se liga a su requisito y nada más", async () => {
    const ruta = `/expedientes-diseno/${expedienteId}/verificaciones`;
    const editar = (id, datos) => request(app).put(`${ruta}/${id}`).set(autorizacion()).send(datos);
    expect((await editar(porRevisarId, { requisito_id: requisitoPresionId, metodo: "x" })).status).toBe(
      409
    );
    expect((await editar(verificacionId, { requisito_id: requisitoPresionId })).status).toBe(409);
    const ligada = await editar(porRevisarId, { requisito_id: requisitoPresionId });
    expect(ligada.status).toBe(200);
    expect(ligada.body.verificacion).toMatchObject({
      requisito_id: requisitoPresionId,
      requisito_verificado: "Presión de salida",
    });
    expect((await editar(porRevisarId, { requisito_id: requisitoId })).status).toBe(409);
  });
});
