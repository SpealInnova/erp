const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));
const correo = require("../../src/servicios/correo");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 8a: los usuarios operarios los crean Calidad y el Director de Operaciones; entran
// con el correo o el documento; solo llegan a su módulo; desactivados, quedan fuera.
describirSiHayBD("Usuarios operarios (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  // Documento de prueba distinto en cada corrida (solo dígitos, 10 cifras).
  const documento =
    String(Date.now()).slice(-7) + String(parseInt(sufijo, 16) % 1000).padStart(3, "0");
  const documentoConPuntos = documento.replace(/(\d{1,3})(?=(\d{3})+$)/g, "$1.");
  const ids = {};
  const tokens = {};
  const creados = [];

  const PERFILES = {
    calidad: { cargo: "Jefe Sistema Integrado De Gestion" },
    produccion: { cargo: "Director de Operaciones y Producción" },
    comercial: { cargo: "Gestor Comercial" },
  };

  const como = (perfil) => ({ Authorization: `Bearer ${tokens[perfil]}` });

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    process.env.APP_URL = process.env.APP_URL || "http://localhost:3000";
    pool = crearPool();
    const passwordHash = await bcrypt.hash("ClaveSegura123", 10);
    for (const [perfil, { cargo }] of Object.entries(PERFILES)) {
      const correoUsuario = `operarios-${perfil}-${sufijo}@speal.test`;
      const [r] = await pool.query(
        "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, ?, 'tester', ?, 1)",
        [`Operarios ${perfil}`, correoUsuario, passwordHash, cargo]
      );
      ids[perfil] = r.insertId;
      tokens[perfil] = jwt.sign(
        { id: r.insertId, correo: correoUsuario, rol: "tester" },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );
    }
    app = crearApp();
  });

  afterAll(async () => {
    const todos = [...Object.values(ids), ...creados];
    await pool.query(
      "DELETE FROM auditoria WHERE usuario_id IN (?) OR (tabla = 'usuarios' AND registro_id IN (?))",
      [todos, todos]
    );
    await borrarUsuariosConAvisos(pool, todos);
    await pool.end();
  });

  let operarioId;
  const correoOperario = `operario-${sufijo}@speal.test`;

  test("Calidad crea un operario sin contraseña y le llega el enlace de 72 horas", async () => {
    correo.enviarCorreo.mockClear();
    const r = await request(app).post("/produccion/operarios").set(como("calidad")).send({
      nombre: "Operario de prueba",
      correo: correoOperario,
      cedula: documentoConPuntos,
      cargo: "Operario de Planta",
    });
    expect(r.status).toBe(201);
    expect(r.body.enlace_enviado).toBe(true);
    operarioId = r.body.operario.id;
    creados.push(operarioId);
    expect(r.body.operario).toMatchObject({ cargo: "Operario de Planta", rol: "operario" });
    expect(r.body.operario.password_hash).toBeUndefined();

    const [[fila]] = await pool.query(
      "SELECT cedula, token_recuperacion, token_recuperacion_expira FROM usuarios WHERE id = ?",
      [operarioId]
    );
    expect(fila.cedula).toBe(documento);
    const horas = (new Date(fila.token_recuperacion_expira) - Date.now()) / 3600000;
    expect(horas).toBeGreaterThan(71);
    expect(horas).toBeLessThanOrEqual(72);

    expect(correo.enviarCorreo).toHaveBeenCalledTimes(1);
    const enviado = correo.enviarCorreo.mock.calls[0][0];
    expect(enviado.destinatario).toBe(correoOperario);
    expect(enviado.textoPlano).toContain(fila.token_recuperacion);
    expect(enviado.textoPlano).not.toContain(documento);

    const [[aud]] = await pool.query(
      "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = 'usuarios' AND registro_id = ? AND accion = 'crear' AND usuario_id = ?",
      [operarioId, ids.calidad]
    );
    expect(aud.n).toBe(1);
  });

  test("solo cargos de operario, sin documentos repetidos y solo con el permiso", async () => {
    const base = { nombre: "Otro", cedula: `9${documento}`, cargo: "Operario de Planta" };
    const otroCargo = await request(app)
      .post("/produccion/operarios")
      .set(como("produccion"))
      .send({ ...base, correo: `otro-${sufijo}@speal.test`, cargo: "Jefe de Proyectos" });
    expect(otroCargo.status).toBe(400);

    const repetido = await request(app)
      .post("/produccion/operarios")
      .set(como("produccion"))
      .send({ ...base, correo: `otro-${sufijo}@speal.test`, cedula: ` ${documento} ` });
    expect(repetido.status).toBe(409);

    const sinPermiso = await request(app)
      .post("/produccion/operarios")
      .set(como("comercial"))
      .send({ ...base, correo: `otro-${sufijo}@speal.test` });
    expect(sinPermiso.status).toBe(403);
    expect((await request(app).get("/produccion/operarios").set(como("comercial"))).status).toBe(
      403
    );

    const lista = await request(app).get("/produccion/operarios").set(como("produccion"));
    expect(lista.status).toBe(200);
    expect(lista.body.operarios.map((o) => o.id)).toContain(operarioId);
    expect(lista.body.operarios.every((o) => o.password_hash === undefined)).toBe(true);
  });

  test("desde Producción no se cambia a un usuario que no es operario", async () => {
    const r = await request(app)
      .put(`/produccion/operarios/${ids.comercial}`)
      .set(como("calidad"))
      .send({ cargo: "Operario de Planta" });
    expect(r.status).toBe(403);
    const [[fila]] = await pool.query("SELECT cargo FROM usuarios WHERE id = ?", [ids.comercial]);
    expect(fila.cargo).toBe("Gestor Comercial");
  });

  let tokenOperario;
  test("crea su contraseña con el enlace y entra con el documento o el correo", async () => {
    const [[fila]] = await pool.query("SELECT token_recuperacion FROM usuarios WHERE id = ?", [
      operarioId,
    ]);
    const restablecer = await request(app)
      .post("/auth/restablecer-password")
      .send({ token: fila.token_recuperacion, nuevaPassword: "ClaveOperario123" });
    expect(restablecer.status).toBe(200);

    for (const usuario of [
      documentoConPuntos,
      documento,
      ` ${documento.slice(0, 4)} ${documento.slice(4)} `,
      correoOperario,
    ]) {
      const r = await request(app)
        .post("/auth/login")
        .send({ usuario, password: "ClaveOperario123" });
      expect(r.status).toBe(200);
      tokenOperario = r.body.token;
      expect(jwt.decode(tokenOperario)).not.toHaveProperty("cedula");
    }
    const mal = await request(app)
      .post("/auth/login")
      .send({ usuario: documento, password: "otra" });
    expect(mal.status).toBe(401);
    expect(mal.body.error).toBe("Usuario o contraseña incorrectos");
    const noExiste = await request(app)
      .post("/auth/login")
      .send({ usuario: `8${documento}`, password: "otra" });
    expect(noExiste.status).toBe(401);
    expect(noExiste.body.error).toBe("Usuario o contraseña incorrectos");
  });

  test("el operario solo llega a su perfil y a sus avisos", async () => {
    const auth = { Authorization: `Bearer ${tokenOperario}` };
    const perfil = await request(app).get("/auth/perfil").set(auth);
    expect(perfil.status).toBe(200);
    expect(perfil.body.usuario.operario).toBe(true);
    expect(perfil.body.usuario.permisos).toEqual([]);
    expect((await request(app).get("/notificaciones").set(auth)).status).toBe(200);
    for (const ruta of [
      "/clientes",
      "/cotizaciones",
      "/ordenes-compra",
      "/requisiciones",
      "/proyectos",
      "/tableros/gerencial",
      "/usuarios",
      "/inventario",
      "/archivos-adjuntos/proyectos/1",
      "/produccion/operarios",
    ]) {
      const r = await request(app).get(ruta).set(auth);
      expect([ruta, r.status]).toEqual([ruta, 403]);
    }
    expect((await request(app).post("/clientes").set(auth).send({})).status).toBe(403);
  });

  test("desactivado queda fuera de inmediato; reactivado vuelve a entrar", async () => {
    const auth = { Authorization: `Bearer ${tokenOperario}` };
    const desactivar = await request(app)
      .put(`/produccion/operarios/${operarioId}`)
      .set(como("produccion"))
      .send({ activo: false });
    expect(desactivar.status).toBe(200);
    expect(desactivar.body.operario.activo).toBe(0);
    expect((await request(app).get("/notificaciones").set(auth)).status).toBe(401);
    expect(
      (
        await request(app)
          .post("/auth/login")
          .send({ usuario: documento, password: "ClaveOperario123" })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/produccion/operarios/${operarioId}/enlace`)
          .set(como("produccion"))
      ).status
    ).toBe(409);

    await request(app)
      .put(`/produccion/operarios/${operarioId}`)
      .set(como("produccion"))
      .send({ activo: true });
    expect((await request(app).get("/notificaciones").set(auth)).status).toBe(200);
  });

  test("reenviar el enlace lo renueva; si el correo falla, lo avisa", async () => {
    correo.enviarCorreo.mockClear();
    const r = await request(app)
      .post(`/produccion/operarios/${operarioId}/enlace`)
      .set(como("calidad"));
    expect(r.status).toBe(200);
    expect(r.body.enlace_enviado).toBe(true);
    expect(correo.enviarCorreo).toHaveBeenCalledTimes(1);

    correo.enviarCorreo.mockRejectedValueOnce(new Error("sin conexión con Gmail"));
    const fallo = await request(app)
      .post(`/produccion/operarios/${operarioId}/enlace`)
      .set(como("calidad"));
    expect(fallo.status).toBe(200);
    expect(fallo.body.enlace_enviado).toBe(false);
  });

  test("un usuario que no es operario desactivado por el admin también queda fuera", async () => {
    await pool.query("UPDATE usuarios SET activo = 0 WHERE id = ?", [ids.comercial]);
    require("../../src/middlewares/restringirPerfil").olvidarUsuario(ids.comercial);
    expect((await request(app).get("/clientes").set(como("comercial"))).status).toBe(401);
    await pool.query("UPDATE usuarios SET activo = 1 WHERE id = ?", [ids.comercial]);
    require("../../src/middlewares/restringirPerfil").olvidarUsuario(ids.comercial);
    expect((await request(app).get("/clientes").set(como("comercial"))).status).toBe(200);
  });
});
