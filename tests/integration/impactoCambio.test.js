const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { impactoCompleto, borrarImpacto } = require("../helpers/impacto");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 6c: evaluación de impacto de los cambios de diseño (FO-ID-001, hoja Cambios).
describirSiHayBD("Evaluación de impacto de los cambios (integración contra BD real)", () => {
  let app;
  let pool;
  let token;
  const ids = { expedientes: [] };
  const correo = `impacto-cambio-${Date.now()}@speal.test`;

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const base = (exp = ids.exp) => `/expedientes-diseno/${exp}/cambios-diseno`;
  const crearCambio = async (exp = ids.exp) => {
    const r = await request(app).post(base(exp)).set(auth()).send({ descripcion: "Cambio" });
    expect(r.status).toBe(201);
    return r.body.cambio.id;
  };
  const impacto = (id, cuerpo, exp = ids.exp) =>
    request(app)
      .put(`${base(exp)}/${id}/impacto`)
      .set(auth())
      .send(cuerpo);
  const decidir = (id, estado, exp = ids.exp) =>
    request(app)
      .put(`${base(exp)}/${id}`)
      .set(auth())
      .send({ estado });

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    const hash = await bcrypt.hash("ClaveSegura123", 10);
    const [usuario] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, ?, 'tester', 'Gerente General', 1)",
      ["Usuario impacto", correo, hash]
    );
    ids.usuario = usuario.insertId;
    token = jwt.sign({ id: ids.usuario, correo, rol: "tester" }, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
    const [cliente] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente impacto', 'NIT', ?, ?)`,
      [`IMP-${sufijoUnico()}`, ids.usuario]
    );
    ids.cliente = cliente.insertId;
    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto impacto', 'prospecto', ?)`,
      [`PRY-${sufijoUnico()}`, ids.cliente, ids.usuario]
    );
    ids.proyecto = proyecto.insertId;
    const expediente = async (estado) => {
      const [fila] = await pool.query(
        `INSERT INTO expedientes_diseno
           (codigo_expediente, proyecto_id, producto_nombre, responsable_diseno_id, estado_liberacion)
         VALUES (?, ?, 'Planta impacto', ?, ?)`,
        [`EXP-${sufijoUnico()}`, ids.proyecto, ids.usuario, estado]
      );
      ids.expedientes.push(fila.insertId);
      return fila.insertId;
    };
    const riesgo = async (exp, peligro) => {
      const [fila] = await pool.query(
        "INSERT INTO riesgos_diseno (expediente_id, peligro, responsable_id) VALUES (?, ?, ?)",
        [exp, peligro, ids.usuario]
      );
      return fila.insertId;
    };
    ids.exp = await expediente("pendiente");
    ids.otro = await expediente("pendiente");
    ids.riesgo = await riesgo(ids.exp, "Sobrepresión");
    ids.riesgoOtro = await riesgo(ids.otro, "Fuga");
    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [ids.usuario]);
    await borrarImpacto(pool, ids.expedientes);
    await pool.query("DELETE FROM cambios_diseno WHERE expediente_id IN (?)", [ids.expedientes]);
    await pool.query("DELETE FROM riesgos_diseno WHERE expediente_id IN (?)", [ids.expedientes]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [ids.expedientes]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  test("un cambio nuevo trae las 11 preguntas sin responder y los riesgos del expediente", async () => {
    ids.cambio = await crearCambio();
    const r = await request(app).get(`${base()}/${ids.cambio}/impacto`).set(auth());
    expect(r.status).toBe(200);
    const { impacto: i } = r.body;
    expect(i.preguntas).toHaveLength(11);
    expect(i.preguntas[0]).toEqual(
      expect.objectContaining({ clave: "pureza", respuesta: null, observaciones: null })
    );
    expect(i).toEqual(expect.objectContaining({ completo: false, respondidas: 0, editable: true }));
    expect(i.faltan).toEqual([
      "responder 11 preguntas",
      "documentos afectados (puede ser «Ninguno»)",
      "si requiere verificación",
      "si requiere validación",
      "la justificación técnica",
    ]);
    expect(i.riesgos).toEqual([{ id: ids.riesgo, peligro: "Sobrepresión" }]);
  });

  test("aprobar sin la evaluación completa da 409 con lo que falta", async () => {
    const r = await decidir(ids.cambio, "aprobado");
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/evaluación de impacto/);
    expect(r.body.detalle.faltan).toHaveLength(5);
    const [[fila]] = await pool.query("SELECT estado FROM cambios_diseno WHERE id = ?", [
      ids.cambio,
    ]);
    expect(fila.estado).toBe("pendiente");
  });

  test("se guarda por partes y queda en la auditoría", async () => {
    const r = await impacto(ids.cambio, {
      respuestas: [
        { pregunta: "pureza", respuesta: "si", observaciones: "Cambia el tamiz" },
        { pregunta: "presion", respuesta: "no" },
      ],
      documentos_afectados: "Plano P&ID rev. B",
    });
    expect(r.status).toBe(200);
    expect(r.body.impacto.respondidas).toBe(2);
    expect(r.body.impacto.preguntas[0].observaciones).toBe("Cambia el tamiz");
    expect(r.body.impacto.faltan).toEqual([
      "responder 9 preguntas",
      "si requiere verificación",
      "si requiere validación",
      "la justificación técnica",
    ]);
    const [audit] = await pool.query(
      `SELECT datos_anteriores, datos_nuevos FROM auditoria
        WHERE tabla = 'cambios_diseno' AND registro_id = ? AND accion = 'actualizar'`,
      [ids.cambio]
    );
    expect(audit).toHaveLength(1);
    const json = (v) => (typeof v === "string" ? JSON.parse(v) : v);
    expect(json(audit[0].datos_anteriores).impacto).toEqual([]);
    expect(json(audit[0].datos_nuevos).impacto).toHaveLength(2);
    expect(json(audit[0].datos_nuevos).documentos_afectados).toBe("Plano P&ID rev. B");
  });

  test("la justificación técnica se exige para aprobar; las observaciones no (Fase 6e)", async () => {
    const id = await crearCambio();
    expect((await impacto(id, impactoCompleto({ justificacion_tecnica: "" }))).status).toBe(200);
    const r = await decidir(id, "aprobado");
    expect(r.status).toBe(409);
    expect(r.body.detalle.faltan).toEqual(["la justificación técnica"]);
    const g = await impacto(id, {
      justificacion_tecnica: "  Reduce el consumo de aire  ",
      observaciones: "Revisado con producción",
    });
    expect(g.status).toBe(200);
    expect(g.body.impacto.justificacion_tecnica).toBe("Reduce el consumo de aire");
    expect(g.body.impacto.observaciones).toBe("Revisado con producción");
    expect(g.body.impacto.completo).toBe(true);
    expect((await impacto(id, { observaciones: "" })).body.impacto.observaciones).toBeNull();
    expect((await decidir(id, "aprobado")).status).toBe(200);
  });

  test("el riesgo afectado es de este expediente (400 si no) y sale en la lista", async () => {
    expect((await impacto(ids.cambio, { riesgo_id: ids.riesgoOtro })).status).toBe(400);
    expect((await impacto(ids.cambio, { riesgo_id: ids.riesgo })).status).toBe(200);
    const lista = await request(app).get(base()).set(auth());
    const cambio = lista.body.cambios.find((c) => c.id === ids.cambio);
    expect(cambio.riesgo_peligro).toBe("Sobrepresión");
    expect(cambio.impacto).toEqual(
      expect.objectContaining({ completo: false, respondidas: 2, editable: true })
    );
  });

  test("valida las preguntas: desconocida o repetida, 400", async () => {
    expect(
      (await impacto(ids.cambio, { respuestas: [{ pregunta: "color", respuesta: "si" }] })).status
    ).toBe(400);
    const repetida = [
      { pregunta: "caudal", respuesta: "si" },
      { pregunta: "caudal", respuesta: "no" },
    ];
    expect((await impacto(ids.cambio, { respuestas: repetida })).status).toBe(400);
  });

  test("el cambio de otro expediente no se evalúa por esta ruta (404)", async () => {
    const otro = await crearCambio(ids.otro);
    expect((await impacto(otro, impactoCompleto())).status).toBe(404);
    expect((await request(app).get(`${base()}/${otro}/impacto`).set(auth())).status).toBe(404);
  });

  test("completa, el cambio se aprueba; quitar una respuesta la vuelve incompleta", async () => {
    expect((await impacto(ids.cambio, impactoCompleto())).status).toBe(200);
    const vaciar = await impacto(ids.cambio, {
      respuestas: [{ pregunta: "regulatorio", respuesta: "" }],
    });
    expect(vaciar.body.impacto.faltan).toEqual(["responder 1 pregunta"]);
    expect((await decidir(ids.cambio, "aprobado")).status).toBe(409);

    expect((await impacto(ids.cambio, impactoCompleto())).status).toBe(200);
    const aprobar = await decidir(ids.cambio, "aprobado");
    expect(aprobar.status).toBe(200);
    expect(aprobar.body.cambio.estado).toBe("aprobado");
  });

  test("decidido, la evaluación no cambia (409) y se ve como solo lectura", async () => {
    const r = await impacto(ids.cambio, { documentos_afectados: "Otro" });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("El cambio ya se decidió: su evaluación de impacto no cambia.");
    const ver = await request(app).get(`${base()}/${ids.cambio}/impacto`).set(auth());
    expect(ver.body.impacto).toEqual(
      expect.objectContaining({
        completo: true,
        editable: false,
        solo_lectura: "El cambio ya se decidió: su evaluación de impacto no cambia.",
      })
    );
  });

  test("rechazar no exige la evaluación", async () => {
    const id = await crearCambio();
    expect((await decidir(id, "rechazado")).status).toBe(200);
  });

  test("aprobar y quitar una respuesta a la vez nunca deja un aprobado incompleto", async () => {
    const id = await crearCambio();
    expect((await impacto(id, impactoCompleto())).status).toBe(200);
    const [aprobar, vaciar] = await Promise.all([
      decidir(id, "aprobado"),
      impacto(id, { respuestas: [{ pregunta: "pureza", respuesta: null }] }),
    ]);
    // una de las dos llega primero: la otra encuentra el cambio decidido o la evaluación incompleta
    expect([aprobar.status, vaciar.status].sort()).toEqual([200, 409]);
    const ver = await request(app).get(`${base()}/${id}/impacto`).set(auth());
    if (ver.body.impacto.estado === "aprobado") expect(ver.body.impacto.completo).toBe(true);
    else expect(ver.body.impacto.completo).toBe(false);
  });

  test("liberado, un cambio pendiente se evalúa y se aprueba; rechazado, no se evalúa", async () => {
    await pool.query("UPDATE expedientes_diseno SET estado_liberacion = 'aprobado' WHERE id = ?", [
      ids.otro,
    ]);
    const id = await crearCambio(ids.otro);
    expect((await impacto(id, impactoCompleto(), ids.otro)).status).toBe(200);
    expect((await decidir(id, "aprobado", ids.otro)).status).toBe(200);

    const pendiente = await crearCambio(ids.otro);
    await pool.query("UPDATE expedientes_diseno SET estado_liberacion = 'rechazado' WHERE id = ?", [
      ids.otro,
    ]);
    const r = await impacto(pendiente, impactoCompleto(), ids.otro);
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("El expediente se rechazó: sus cambios no se evalúan.");
  });
});
