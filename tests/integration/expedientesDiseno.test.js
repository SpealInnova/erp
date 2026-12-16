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
    // los expedientes crean la línea de su modelo en el proyecto (Fase 3a)
    await pool.query("DELETE FROM proyecto_modelos WHERE proyecto_id = ?", [proyectoId]);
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
  const cambiarEstado = (id, estado, restricciones_liberacion) =>
    request(app)
      .patch(`/expedientes-diseno/${id}/estado`)
      .set(autorizacion())
      .send({ estado, restricciones_liberacion });
  // El modelo no se repite en toda la base (Fase 3a): uno único por corrida.
  const modelo = `HS-500-${sufijoUnico()}`;

  test("rechaza crear con un proyecto inexistente", async () => {
    const respuesta = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: 999999999,
        producto_nombre: "HidroSpeal 500L",
        modelo,
        responsable_diseno_id: usuarioId,
      });
    expect(respuesta.status).toBe(400);
  });

  test("el modelo es obligatorio al crear (400)", async () => {
    const respuesta = await request(app).post("/expedientes-diseno").set(autorizacion()).send({
      proyecto_id: proyectoId,
      producto_nombre: "Sin modelo",
      responsable_diseno_id: usuarioId,
    });
    expect(respuesta.status).toBe(400);
  });

  test("crea el expediente del modelo y el proyecto lo lleva con un equipo", async () => {
    const respuesta = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        producto_nombre: "HidroSpeal 500L",
        modelo,
        codigo_diseno: `SP-${modelo}`, // Fase 7b
        responsable_diseno_id: usuarioId,
      });

    expect(respuesta.status).toBe(201);
    expedienteId = respuesta.body.expediente.id;
    expect(respuesta.body.expediente.codigo_expediente).toMatch(
      new RegExp(`^EXP-${anioActual}-\\d{3}$`)
    );
    expect(respuesta.body.expediente.estado_liberacion).toBe("pendiente");
    const modelos = await request(app).get(`/proyectos/${proyectoId}/modelos`).set(autorizacion());
    expect(modelos.body.modelos).toEqual([
      expect.objectContaining({ expediente_id: expedienteId, cantidad: 1, registrados: 0 }),
    ]);
    const [audit] = await pool.query(
      "SELECT accion FROM auditoria WHERE tabla = 'proyecto_modelos' AND usuario_id = ?",
      [usuarioId]
    );
    expect(audit.map((a) => a.accion)).toEqual(["crear"]);
  });

  test("un segundo expediente del mismo modelo da 409 con el que ya existe", async () => {
    const otro = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        producto_nombre: "Otro producto",
        // sin importar mayúsculas ni espacios de más
        modelo: `  ${modelo.toLowerCase()} `,
        responsable_diseno_id: usuarioId,
      });
    expect(otro.status).toBe(409);
    expect(otro.body.expediente).toMatchObject({ id: expedienteId, modelo });
    expect(otro.body.error).toMatch(/agrégalo al proyecto/);
  });

  test("el modelo no se deja vacío y el serial ya no va en el expediente", async () => {
    const vacio = await request(app)
      .put(`/expedientes-diseno/${expedienteId}`)
      .set(autorizacion())
      .send({ modelo: "  " });
    expect(vacio.status).toBe(400);
    // el serial se ignora: va en el registro de equipos de cada proyecto
    const serial = await request(app)
      .put(`/expedientes-diseno/${expedienteId}`)
      .set(autorizacion())
      .send({ numero_serie: "SN-1" });
    expect(serial.status).toBe(200);
    expect(serial.body.expediente.numero_serie).toBeNull();
  });

  test("el detalle trae qué falta, cómo afecta, a quién y qué hace completarlo", async () => {
    const e = await obtener(expedienteId);
    expect(e.cliente_nombre).toBe("Cliente para Expediente");
    // con la gestión de riesgos (Fase 6a), la planificación y el módulo lógico (Fase 6d)
    expect(e.pasos).toHaveLength(12);
    // Fase 6d: el expediente nuevo trae los 4 textos de la planificación del FO-ID-001
    expect(e.motivo_documentacion).toBe("Expediente técnico, requisito de cliente y auditoría");
    expect(e.pasos.find((p) => p.clave === "planificacion")).toMatchObject({ ok: false, total: 4 });
    expect(e.faltantes.filter((f) => f.paso === "planificacion").map((f) => f.campo)).toEqual([
      "responsable_planificacion_id",
      "fecha_inicio_documentacion",
    ]);
    expect(e.catalogos.plantilla.secciones).toContain("riesgos");
    expect(e.pasos.find((p) => p.clave === "equipo").ok).toBe(true);
    const requisitos = e.faltantes.find((f) => f.paso === "requisitos");
    expect(requisitos.efecto).toContain("FO-ID-001");
    expect(requisitos.alCompletar).toContain("Verificaciones");
    expect(requisitos.afecta).toContain("Responsable de diseño");
    expect(e.efectos.some((x) => x.paso === "equipo" && x.campo === "modelo")).toBe(true);
    expect(e.efectos.some((x) => x.campo === "numero_serie")).toBe(false);
    // dónde se usa el modelo y sus equipos fabricados (Fase 3a)
    expect(e.proyectos).toEqual([
      expect.objectContaining({ proyecto_id: proyectoId, cantidad: 1, registrados: 0 }),
    ]);
    expect(e.equipos).toEqual([]);
  });

  test("incompleto no se aprueba; con restricciones sí", async () => {
    const creado = await request(app)
      .post("/expedientes-diseno")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        producto_nombre: `Incompleto ${modelo}`,
        modelo: `${modelo}-INC`,
        codigo_diseno: `SP-${modelo}-INC`,
        responsable_diseno_id: usuarioId,
      });
    incompletoId = creado.body.expediente.id;
    const bloqueado = await cambiarEstado(incompletoId, "aprobado");
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.error).toContain("Requisitos de entrada (1)");
    expect(bloqueado.body.faltantes.map((f) => f.paso)).not.toContain("equipo");
    expect((await obtener(incompletoId)).estado_liberacion).toBe("pendiente");
  });

  test("un dato vacío de un registro también bloquea y señala el registro", async () => {
    await completarExpediente(pool, incompletoId, usuarioId);
    await pool.query("UPDATE riesgos_diseno SET control = '' WHERE expediente_id = ?", [
      incompletoId,
    ]);
    const e = await obtener(incompletoId);
    // el control también es un criterio del FO-ID-010 (Fase 6a)
    expect(e.faltantes.map((f) => [f.paso, f.campo])).toEqual([
      ["riesgos", "control"],
      ["gestion_riesgos", "criterios"],
    ]);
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
    expect(fila).toMatchObject({ pasos_listos: 10, pasos_total: 12, cambios_pendientes: 0 });
    // Fase 3b: aprobar con restricciones exige escribirlas (FO-ID-001, Liberación).
    const sinRestricciones = await cambiarEstado(incompletoId, "aprobado_con_restricciones", "  ");
    expect(sinRestricciones.status).toBe(400);
    expect(sinRestricciones.body.error).toContain("restricciones");
    expect((await obtener(incompletoId)).estado_liberacion).toBe("pendiente");
    const conRestricciones = await cambiarEstado(
      incompletoId,
      "aprobado_con_restricciones",
      "Solo para uso con aire comprimido seco"
    );
    expect(conRestricciones.status).toBe(200);
    const liberado = await obtener(incompletoId);
    expect(liberado.faltantes).toEqual([]);
    expect(liberado.restricciones_liberacion).toBe("Solo para uso con aire comprimido seco");
    expect(liberado.version_diseno).toBe(1);
    expect(liberado.catalogos.areas.map((a) => a.clave)).toContain("servicio_tecnico");
  });

  test("las listas del FO-ID-001 se piden aparte (formulario nuevo), con sesión", async () => {
    const r = await request(app).get("/expedientes-diseno/catalogos").set(autorizacion());
    expect(r.status).toBe(200);
    expect(r.body.catalogos.tecnologias.map((t) => t.clave)).toContain("SP-OZ");
    expect(r.body.catalogos.metodos.length).toBeGreaterThan(0);
    expect((await request(app).get("/expedientes-diseno/catalogos")).status).toBe(401);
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
