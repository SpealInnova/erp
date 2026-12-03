const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarSecciones, completarExpediente } = require("../helpers/expediente");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("CRUD de Expedientes de Diseño (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let clienteId;
  let proyectoId;
  let token;
  const correoUsuario = `expediente-test-${Date.now()}@speal.test`;
  const anioActual = new Date().getFullYear();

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
      ["Cliente para Expediente", `EXP-TEST-${Date.now()}`, usuarioId]
    );
    clienteId = cliente.insertId;

    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto para Expediente', 'prospecto', ?)`,
      [`PRY-${sufijoUnico()}`, clienteId, usuarioId]
    );
    proyectoId = proyecto.insertId;

    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [usuarioId]);
    // los expedientes con número de serie registran su equipo
    await pool.query("DELETE FROM equipos WHERE proyecto_id = ?", [proyectoId]);
    for (const id of [expedienteId, incompletoId].filter(Boolean)) await borrarSecciones(pool, id);
    await pool.query("DELETE FROM expedientes_diseno WHERE created_by = ?", [usuarioId]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [proyectoId]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [clienteId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [usuarioId]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });
  let expedienteId;
  let incompletoId;
  const obtener = async (id) =>
    (await request(app).get(`/expedientes-diseno/${id}`).set(autorizacion())).body.expediente;
  const cambiarEstado = (id, estado) =>
    request(app).patch(`/expedientes-diseno/${id}/estado`).set(autorizacion()).send({ estado });
  const numeroSerie = `SN-${sufijoUnico()}`;

  test("rechaza crear con un proyecto inexistente", async () => {
    const respuesta = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: 999999999,
        producto_nombre: "HidroSpeal 500L",
        responsable_diseno_id: usuarioId,
      });
    expect(respuesta.status).toBe(400);
  });

  test("crea un expediente sin numero_serie (opcional)", async () => {
    const respuesta = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        producto_nombre: "HidroSpeal 500L",
        modelo: "HS-500",
        responsable_diseno_id: usuarioId,
      });

    expect(respuesta.status).toBe(201);
    expedienteId = respuesta.body.expediente.id;
    expect(respuesta.body.expediente.codigo_expediente).toMatch(
      new RegExp(`^EXP-${anioActual}-\\d{3}$`)
    );
    expect(respuesta.body.expediente.numero_serie).toBeNull();
    expect(respuesta.body.expediente.estado_liberacion).toBe("pendiente");
  });

  test("edita el expediente y le asigna numero_serie mientras está pendiente", async () => {
    const respuesta = await request(app)
      .put(`/expedientes-diseno/${expedienteId}`)
      .set(autorizacion())
      .send({ numero_serie: numeroSerie });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.expediente.numero_serie).toBe(numeroSerie);
  });

  test("rechaza un numero_serie repetido en otro expediente", async () => {
    const otro = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        producto_nombre: "Otro producto",
        numero_serie: numeroSerie,
        responsable_diseno_id: usuarioId,
      });
    expect(otro.status).toBe(409);
  });

  test("el modelo y el serial no se dejan vacíos", async () => {
    for (const campo of ["modelo", "numero_serie"]) {
      const respuesta = await request(app)
        .put(`/expedientes-diseno/${expedienteId}`)
        .set(autorizacion())
        .send({ [campo]: "  " });
      expect(respuesta.status).toBe(400);
    }
  });

  test("el detalle trae qué falta, cómo afecta, a quién y qué hace completarlo", async () => {
    const e = await obtener(expedienteId);
    expect(e.cliente_nombre).toBe("Cliente para Expediente");
    expect(e.pasos).toHaveLength(9);
    expect(e.pasos.find((p) => p.clave === "equipo").ok).toBe(true);
    const requisitos = e.faltantes.find((f) => f.paso === "requisitos");
    expect(requisitos.efecto).toContain("FO-ID-001");
    expect(requisitos.alCompletar).toContain("Verificaciones");
    expect(requisitos.afecta).toContain("Responsable de diseño");
    expect(e.efectos.some((x) => x.paso === "equipo" && x.campo === "numero_serie")).toBe(true);
  });

  test("incompleto no se aprueba; con restricciones sí", async () => {
    const creado = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        producto_nombre: `Incompleto ${numeroSerie}`,
        responsable_diseno_id: usuarioId,
      });
    incompletoId = creado.body.expediente.id;
    const bloqueado = await cambiarEstado(incompletoId, "aprobado");
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error).toContain("Requisitos de entrada (1)");
    expect(bloqueado.body.faltantes.map((f) => f.campo)).toContain("numero_serie");
    expect((await obtener(incompletoId)).estado_liberacion).toBe("pendiente");
  });

  test("un dato vacío de un registro también bloquea y señala el registro", async () => {
    await completarExpediente(pool, incompletoId, usuarioId);
    await pool.query("UPDATE riesgos_diseno SET control = '' WHERE expediente_id = ?", [
      incompletoId,
    ]);
    const e = await obtener(incompletoId);
    expect(e.faltantes).toHaveLength(1);
    expect(e.faltantes[0]).toMatchObject({ paso: "riesgos", campo: "control" });
    expect(e.faltantes[0].registros).toHaveLength(1);
    expect((await cambiarEstado(incompletoId, "aprobado")).status).toBe(409);
  });

  test("la lista filtra en el servidor los que tienen algo por completar", async () => {
    await completarExpediente(pool, expedienteId, usuarioId);
    const listar = async (extra) =>
      (
        await request(app)
          .get(`/expedientes-diseno?q=${encodeURIComponent("Cliente para Expediente")}${extra}`)
          .set(autorizacion())
      ).body;
    const suyos = (cuerpo) =>
      cuerpo.expedientes.map((x) => x.id).filter((id) => [expedienteId, incompletoId].includes(id));
    expect(suyos(await listar("&tamanoPagina=100")).sort()).toEqual(
      [expedienteId, incompletoId].sort()
    );
    const incompletos = await listar("&tamanoPagina=100&faltantes=1");
    expect(suyos(incompletos)).toEqual([incompletoId]);
    expect(incompletos.total).toBe(incompletos.expedientes.length);
    expect((await listar("&faltantes=1&estado=aprobado")).total).toBe(0);

    const fila = incompletos.expedientes.find((x) => x.id === incompletoId);
    expect(fila).toMatchObject({ pasos_listos: 8, pasos_total: 9, cambios_pendientes: 0 });
    const conRestricciones = await cambiarEstado(incompletoId, "aprobado_con_restricciones");
    expect(conRestricciones.status).toBe(200);
    expect((await obtener(incompletoId)).faltantes).toEqual([]);
  });

  test("libera el expediente completo (pendiente -> aprobado)", async () => {
    const respuesta = await cambiarEstado(expedienteId, "aprobado");
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.expediente.estado_liberacion).toBe("aprobado");
  });

  test("ya no se puede editar ni volver a cambiar de estado tras liberarse", async () => {
    const editar = await request(app)
      .put(`/expedientes-diseno/${expedienteId}`)
      .set(autorizacion())
      .send({ modelo: "HS-500-v2" });
    expect(editar.status).toBe(409);

    const cambiarEstado = await request(app)
      .patch(`/expedientes-diseno/${expedienteId}/estado`)
      .set(autorizacion())
      .send({ estado: "rechazado" });
    expect(cambiarEstado.status).toBe(409);
  });
});
