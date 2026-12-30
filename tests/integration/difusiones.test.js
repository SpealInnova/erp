const jwt = require("jsonwebtoken");
const request = require("supertest");
const { sufijoUnico } = require("../helpers/unico");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));

const correo = require("../../src/servicios/correo");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Cargos que ninguna otra suite usa: así las cuentas no cambian si corren en paralelo.
const CARGO_GASES = "Director Tecnico de Gases QF";
const CARGO_SIN_ACTIVOS = "Coordinador de Marketing y Publicidad";

// Mensajes de difusión (2026-12-30): los envían Calidad, Gerencia y los Directores; a cada
// destinatario le sale una ventana hasta "Entendido"; la constancia la ven quien envía, Calidad
// y Gerencia.
describirSiHayBD("Mensajes de difusión (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const ids = { usuarios: [] };
  const difusiones = {};

  const como = (usuarioId) => ({
    Authorization: `Bearer ${jwt.sign({ id: usuarioId, rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const post = (ruta, usuarioId, datos = {}) =>
    request(app).post(ruta).set(como(usuarioId)).send(datos);
  const get = (ruta, usuarioId) => request(app).get(ruta).set(como(usuarioId));

  async function crearUsuario(clave, cargo, { activo = 1, rol = "tester" } = {}) {
    const [r] = await pool.query(
      `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
       VALUES (?, ?, 'x', ?, ?, ?)`,
      [`Dif ${clave} ${sufijo}`, `dif-${clave}-${sufijo}@speal.test`, rol, cargo, activo]
    );
    ids[clave] = r.insertId;
    ids.usuarios.push(r.insertId);
  }

  const destinatariosDe = async (difusionId) => {
    const [filas] = await pool.query(
      "SELECT usuario_id, entendido_en FROM difusion_destinatarios WHERE difusion_id = ?",
      [difusionId]
    );
    return filas;
  };

  const auditados = async (tabla, registroId, accion) => {
    const [[fila]] = await pool.query(
      "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = ? AND registro_id = ? AND accion = ?",
      [tabla, registroId, accion]
    );
    return fila.n;
  };

  const correosCon = (titulo) =>
    correo.enviarCorreo.mock.calls.filter(([c]) => c.asunto.includes(titulo));

  async function esperarCorreos(titulo, cuantos) {
    for (let i = 0; i < 40 && correosCon(titulo).length < cuantos; i += 1) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return correosCon(titulo);
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    await crearUsuario("director", "Director de Operaciones y Producción");
    await crearUsuario("financiero", "Director Administrativo y Financiero");
    await crearUsuario("calidad", "Jefe Sistema Integrado De Gestion");
    await crearUsuario("comercial", "Gestor Comercial");
    await crearUsuario("operario", "Operario de Planta");
    await crearUsuario("gases", CARGO_GASES);
    await crearUsuario("gasesInactivo", CARGO_GASES, { activo: 0 });
    await crearUsuario("marketingInactivo", CARGO_SIN_ACTIVOS, { activo: 0 });
    app = crearApp();
  });

  afterAll(async () => {
    const [filas] = await pool.query("SELECT id FROM difusiones WHERE created_by IN (?)", [
      ids.usuarios,
    ]);
    const difusionIds = filas.length ? filas.map((f) => f.id) : [0];
    const [dest] = await pool.query(
      "SELECT id FROM difusion_destinatarios WHERE difusion_id IN (?)",
      [difusionIds]
    );
    const destIds = dest.length ? dest.map((f) => f.id) : [0];
    await pool.query(
      "DELETE FROM auditoria WHERE tabla = 'difusion_destinatarios' AND registro_id IN (?)",
      [destIds]
    );
    await pool.query("DELETE FROM auditoria WHERE tabla = 'difusiones' AND registro_id IN (?)", [
      difusionIds,
    ]);
    await pool.query("DELETE FROM difusion_destinatarios WHERE difusion_id IN (?)", [difusionIds]);
    await pool.query("DELETE FROM difusiones WHERE id IN (?)", [difusionIds]);
    await borrarUsuariosConAvisos(pool, ids.usuarios);
    await pool.end();
  });

  test("solo Calidad, Gerencia y los Directores envían (403 a los demás)", async () => {
    for (const ruta of ["/difusiones", "/difusiones/cargos"]) {
      const r = await get(ruta, ids.comercial);
      expect(r.status).toBe(403);
      expect(r.body.error).toMatch(/Enviar mensajes de difusión/);
    }
    const r = await post("/difusiones", ids.comercial, {
      titulo: "No",
      mensaje: "No",
      destino: "todos",
    });
    expect(r.status).toBe(403);
  });

  test("los cargos con cuántas personas, sin contar a quien envía ni a los inactivos", async () => {
    const r = await get("/difusiones/cargos", ids.director);
    expect(r.status).toBe(200);
    const gases = r.body.cargos.find((c) => c.cargo === CARGO_GASES);
    expect(gases.usuarios).toBe(1);
    expect(r.body.cargos.find((c) => c.cargo === CARGO_SIN_ACTIVOS)).toBeUndefined();
    expect(r.body.total).toBeGreaterThanOrEqual(5);
  });

  test("datos incompletos o cargos sin personas activas: 400 con el problema", async () => {
    const base = { titulo: `Sin cargos ${sufijo}`, mensaje: "Hola", destino: "cargos" };
    let r = await post("/difusiones", ids.director, { ...base, cargos: [] });
    expect(r.status).toBe(400);
    expect(r.body.problemas).toEqual(["Elige al menos un cargo."]);
    r = await post("/difusiones", ids.director, { ...base, cargos: ["Astronauta"] });
    expect(r.body.problemas).toEqual(["Uno de los cargos elegidos no está en el catálogo."]);
    r = await post("/difusiones", ids.director, { ...base, cargos: [CARGO_SIN_ACTIVOS] });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Nadie recibiría el mensaje/);
    const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM difusiones WHERE titulo = ?", [
      base.titulo,
    ]);
    expect(n).toBe(0);
  });

  test("por cargos: llega a los activos de esos cargos, con correo y auditoría", async () => {
    const titulo = `Uso de EPP ${sufijo}`;
    const r = await post("/difusiones", ids.director, {
      titulo,
      mensaje: "Desde mañana el casco es obligatorio\nen toda la planta.",
      destino: "cargos",
      cargos: ["director tecnico de gases qf", "Operario de Planta"],
      enviar_correo: true,
    });
    expect(r.status).toBe(201);
    difusiones.epp = r.body.difusion.id;
    expect(r.body.difusion.cargos).toEqual([CARGO_GASES, "Operario de Planta"]);
    expect(r.body.difusion.estado).toBe("vigente");

    const destinatarios = (await destinatariosDe(difusiones.epp)).map((d) => d.usuario_id);
    expect(destinatarios).toEqual(expect.arrayContaining([ids.gases, ids.operario]));
    expect(destinatarios).not.toContain(ids.gasesInactivo);
    expect(destinatarios).not.toContain(ids.director);
    expect(destinatarios).not.toContain(ids.comercial);
    expect(r.body.difusion.destinatarios).toBe(destinatarios.length);
    expect(await auditados("difusiones", difusiones.epp, "crear")).toBe(1);

    const enviados = await esperarCorreos(titulo, destinatarios.length);
    expect(enviados).toHaveLength(destinatarios.length);
    expect(enviados[0][0].asunto).toBe(`SPEAL — Mensaje de difusión: ${titulo}`);
    expect(enviados.map(([c]) => c.destinatario)).toContain(`dif-gases-${sufijo}@speal.test`);
  });

  test("el destinatario lo ve pendiente hasta dar Entendido, una sola vez", async () => {
    let r = await get("/difusiones/pendientes", ids.gases);
    expect(r.status).toBe(200);
    const pendiente = r.body.difusiones.find((d) => d.id === difusiones.epp);
    expect(pendiente.enviado_por).toEqual({
      nombre: `Dif director ${sufijo}`,
      cargo: "Director de Operaciones y Producción",
    });
    expect(pendiente.mensaje).toMatch(/casco/);

    r = await post(`/difusiones/${difusiones.epp}/entendido`, ids.gases);
    expect(r.status).toBe(200);
    expect(r.body.ya_estaba).toBe(false);
    const primera = r.body.entendido_en;

    r = await post(`/difusiones/${difusiones.epp}/entendido`, ids.gases);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ entendido_en: primera, ya_estaba: true });

    const [[fila]] = await pool.query(
      "SELECT id FROM difusion_destinatarios WHERE difusion_id = ? AND usuario_id = ?",
      [difusiones.epp, ids.gases]
    );
    expect(await auditados("difusion_destinatarios", fila.id, "actualizar")).toBe(1);

    r = await get("/difusiones/pendientes", ids.gases);
    expect(r.body.difusiones.find((d) => d.id === difusiones.epp)).toBeUndefined();
  });

  test("quien no lo recibió no puede dar Entendido (404)", async () => {
    const r = await post(`/difusiones/${difusiones.epp}/entendido`, ids.comercial);
    expect(r.status).toBe(404);
  });

  test("el operario lo ve y da Entendido desde el celular, con la hora acotada", async () => {
    let r = await get("/difusiones/pendientes", ids.operario);
    expect(r.status).toBe(200);
    expect(r.body.difusiones.map((d) => d.id)).toContain(difusiones.epp);

    const antes = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    r = await post(`/difusiones/${difusiones.epp}/entendido`, ids.operario, {
      registrado_en: antes,
      sin_conexion: true,
    });
    expect(r.status).toBe(200);
    const [[d]] = await pool.query("SELECT created_at FROM difusiones WHERE id = ?", [
      difusiones.epp,
    ]);
    // Antes del envío no puede ser: queda en la hora del envío.
    expect(new Date(r.body.entendido_en).getTime()).toBe(new Date(d.created_at).getTime());

    // Lo demás del módulo le queda cerrado.
    for (const ruta of ["/difusiones", "/difusiones/cargos", `/difusiones/${difusiones.epp}`]) {
      expect((await get(ruta, ids.operario)).status).toBe(403);
    }
  });

  test("la constancia: quien envía, Calidad y Gerencia; los demás 403", async () => {
    let r = await get(`/difusiones/${difusiones.epp}`, ids.director);
    expect(r.status).toBe(200);
    expect(r.body.difusion.entendidos).toBe(2);
    const gases = r.body.destinatarios.find((d) => d.usuario_id === ids.gases);
    expect(gases.entendido_en).not.toBeNull();
    expect(gases).not.toHaveProperty("correo");

    expect((await get(`/difusiones/${difusiones.epp}`, ids.calidad)).status).toBe(200);
    r = await get(`/difusiones/${difusiones.epp}`, ids.financiero);
    expect(r.status).toBe(403);
    expect(r.body.error).toMatch(/quien lo envió/);
    expect((await get(`/difusiones/${difusiones.epp}`, ids.comercial)).status).toBe(403);
    expect((await get("/difusiones/999999999", ids.calidad)).status).toBe(404);
  });

  test("la lista: Calidad ve todos; un Director, solo los suyos", async () => {
    let r = await get("/difusiones", ids.calidad);
    expect(r.body.ve_todas).toBe(true);
    expect(r.body.difusiones.map((d) => d.id)).toContain(difusiones.epp);
    r = await get("/difusiones", ids.financiero);
    expect(r.body.ve_todas).toBe(false);
    expect(r.body.difusiones.map((d) => d.id)).not.toContain(difusiones.epp);
    r = await get("/difusiones", ids.director);
    expect(r.body.difusiones.map((d) => d.id)).toContain(difusiones.epp);
  });

  test("retirar: con motivo, una sola vez; deja de salirle a quien no lo había visto", async () => {
    let r = await post("/difusiones", ids.director, {
      titulo: `Reunión ${sufijo}`,
      mensaje: "Reunión general a las 3.",
      destino: "cargos",
      cargos: [CARGO_GASES],
    });
    expect(r.status).toBe(201);
    difusiones.reunion = r.body.difusion.id;
    expect(correosCon(`Reunión ${sufijo}`)).toHaveLength(0);
    r = await get("/difusiones/pendientes", ids.gases);
    expect(r.body.difusiones.map((d) => d.id)).toContain(difusiones.reunion);

    r = await post(`/difusiones/${difusiones.reunion}/retiro`, ids.financiero, { motivo: "x" });
    expect(r.status).toBe(403);
    r = await post(`/difusiones/${difusiones.reunion}/retiro`, ids.director, {});
    expect(r.status).toBe(400);
    r = await post(`/difusiones/${difusiones.reunion}/retiro`, ids.director, {
      motivo: "Se cambió la hora.",
    });
    expect(r.status).toBe(200);
    expect(r.body.difusion).toMatchObject({
      estado: "retirada",
      motivo_retiro: "Se cambió la hora.",
      retirada_por: ids.director,
    });
    expect(await auditados("difusiones", difusiones.reunion, "actualizar")).toBe(1);

    r = await post(`/difusiones/${difusiones.reunion}/retiro`, ids.calidad, { motivo: "Otra" });
    expect(r.status).toBe(409);

    r = await get("/difusiones/pendientes", ids.gases);
    expect(r.body.difusiones.map((d) => d.id)).not.toContain(difusiones.reunion);
    // La constancia se conserva.
    r = await get(`/difusiones/${difusiones.reunion}`, ids.calidad);
    expect(r.body.difusion).toMatchObject({ destinatarios: 1, entendidos: 0 });
  });

  test("a todos: activos, sin quien envía ni los inactivos", async () => {
    const r = await post("/difusiones", ids.calidad, {
      titulo: `Para todos ${sufijo}`,
      mensaje: "Mensaje general.",
      destino: "todos",
    });
    expect(r.status).toBe(201);
    difusiones.todos = r.body.difusion.id;
    const destinatarios = (await destinatariosDe(difusiones.todos)).map((d) => d.usuario_id);
    expect(destinatarios).toEqual(
      expect.arrayContaining([ids.director, ids.comercial, ids.operario, ids.gases])
    );
    expect(destinatarios).not.toContain(ids.calidad);
    expect(destinatarios).not.toContain(ids.gasesInactivo);
    // Se retira enseguida: no debe quedar pendiente para las demás suites.
    const retiro = await post(`/difusiones/${difusiones.todos}/retiro`, ids.calidad, {
      motivo: "Prueba",
    });
    expect(retiro.status).toBe(200);
  });
});
