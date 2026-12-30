const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const auditoria = require("../../src/servicios/auditoria");
const { enTransaccion } = require("../../src/servicios/transaccion");
const {
  sellarPendientes,
  verificarIntegridad,
  programarSellado,
} = require("../../src/servicios/integridadAuditoria");
const { registroConHash } = require("../../src/repositorios/cadenaAuditoriaRepositorio");
const { volcarBaseDeDatos } = require("../../src/servicios/copiasSeguridad");
const { sufijoUnico } = require("../helpers/unico");
// Otras suites que corren a la vez pueden avisar a sus supervisores (novedades, periodos abiertos).
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

/* Las demás pruebas borran sus filas de auditoría al terminar, así que en la base común la cadena
   siempre está rota. Esta prueba usa su propia base, con las migraciones de la auditoría. */
describirSiHayBD("Integridad de la auditoría (integración)", () => {
  const sufijo = sufijoUnico();
  const BASE = `erp_cadena_${sufijo}`;
  const BASE_RESTAURADA = `erp_cadena_copia_${sufijo}`;
  const conexionA = (database, extra = {}) => ({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    charset: "utf8mb4",
    ...(database ? { database } : {}),
    ...extra,
  });
  const aplicar = async (migracion) => {
    const sql = fs.readFileSync(path.join(__dirname, "../../migrations", migracion), "utf8");
    await db.query(sql);
  };
  const cambio = (registroId, datos = {}) => ({
    tabla: "clientes",
    registroId,
    accion: "actualizar",
    usuarioId: 1,
    datosAnteriores: { ciudad: "Bogotá" },
    datosNuevos: { ciudad: "Medellín", nota: 'O\'Higgins "ñ" | 100 % 🙂', ...datos },
  });
  const problemas = async () =>
    (await verificarIntegridad(db)).problemas.map((p) => [p.tipo, p.registro]);
  // Cambia algo, comprueba qué se detecta y lo deja como estaba.
  async function alterando(sql, parametros, deshacer, esperado) {
    await db.query(sql, parametros);
    expect(await problemas()).toEqual(esperado);
    await deshacer();
    expect(await problemas()).toEqual([]);
  }

  let servidor;
  let db;
  let inicioId;

  beforeAll(async () => {
    servidor = await mysql.createConnection(conexionA(null));
    await servidor.query(`CREATE DATABASE ${BASE} DEFAULT CHARSET utf8mb4`);
    db = mysql.createPool(conexionA(BASE, { connectionLimit: 5 }));
    await aplicar("001_usuarios.sql");
    await aplicar("005_auditoria.sql");
    await aplicar("059_auditoria_idx_fecha.sql");
    await aplicar("060_auditoria_idx_registro.sql");
    await db.query(
      "INSERT INTO usuarios (id, nombre, correo, password_hash, rol) VALUES (1, 'Ana', ?, 'x', 'tester')",
      [`cadena-${sufijo}@speal.test`]
    );
    // registros de antes de la Fase 7e: sin huella
    await db.query(
      `INSERT INTO auditoria (tabla, registro_id, accion, usuario_id, datos_nuevos) VALUES
         ('clientes', 1, 'crear', 1, '{"ciudad":"Cali"}'),
         ('clientes', 2, 'crear', NULL, NULL)`
    );
    await aplicar("137_auditoria_hash.sql");
    await aplicar("138_auditoria_sello.sql");
    const [[inicio]] = await db.query("SELECT * FROM auditoria WHERE tabla = 'auditoria'");
    inicioId = inicio.id;
    const datos =
      typeof inicio.datos_nuevos === "string"
        ? JSON.parse(inicio.datos_nuevos)
        : inicio.datos_nuevos;
    expect(datos).toEqual({
      nombre: "Inicio de la cadena de integridad",
      registros_anteriores: 2,
      ultimo_id: 2,
    });
  });

  afterAll(async () => {
    await db.end();
    await servidor.query(`DROP DATABASE IF EXISTS ${BASE}`);
    await servidor.query(`DROP DATABASE IF EXISTS ${BASE_RESTAURADA}`);
    await servidor.end();
  });

  test("antes del primer sellado todo está por sellar, sin alarma", async () => {
    expect(await verificarIntegridad(db)).toMatchObject({
      estado: "integra",
      sellados: 0,
      pendientes: 3,
      ultimo: null,
    });
  });

  test("sella primero el inicio, luego lo anterior y después lo nuevo", async () => {
    await auditoria.registrar(db, cambio(7));
    await auditoria.registrar(db, { ...cambio(8), datosAnteriores: null, usuarioId: null });
    // por lotes pequeños, sin repetir ni saltar ninguno
    expect(await sellarPendientes(db, { lote: 2 })).toBe(5);
    expect(await sellarPendientes(db)).toBe(0);
    const r = await verificarIntegridad(db);
    expect(r).toMatchObject({ estado: "integra", sellados: 5, pendientes: 0, problemas: [] });
    expect(await registroConHash(db, r.ultimo.hash)).toBe(r.ultimo.registro);
    const [[inicio]] = await db.query("SELECT hash_anterior FROM auditoria WHERE id = ?", [
      inicioId,
    ]);
    expect(inicio.hash_anterior).toBe("0".repeat(64));
  });

  test("un registro que se confirma tarde se sella después, sin romper la cadena", async () => {
    let soltar;
    const espera = new Promise((resolver) => (soltar = resolver));
    let escrito;
    const yaEscribio = new Promise((resolver) => (escrito = resolver));
    const lenta = enTransaccion(db, async (conexion) => {
      await auditoria.registrar(conexion, cambio(20));
      escrito();
      await espera;
    });
    await yaEscribio;
    await auditoria.registrar(db, cambio(21));
    expect(await sellarPendientes(db)).toBe(1);
    soltar();
    await lenta;
    expect(await verificarIntegridad(db)).toMatchObject({ estado: "integra", pendientes: 1 });
    expect(await sellarPendientes(db)).toBe(1);
    expect(await problemas()).toEqual([]);
  });

  test("lo que se deshace no deja rastro ni rompe la cadena", async () => {
    await expect(
      enTransaccion(db, async (conexion) => {
        await auditoria.registrar(conexion, cambio(30));
        throw new Error("se deshace");
      })
    ).rejects.toThrow("se deshace");
    await auditoria.registrar(db, cambio(31));
    expect(await sellarPendientes(db)).toBe(1);
    expect(await problemas()).toEqual([]);
  });

  test("dos sellados a la vez, con gente escribiendo, dejan una sola cadena", async () => {
    const antes = (await verificarIntegridad(db)).sellados;
    const escrituras = Array.from({ length: 20 }, (_, i) =>
      auditoria.registrar(db, cambio(100 + i))
    );
    const sellados = [1, 2, 3].map(() => sellarPendientes(db, { lote: 3 }));
    await Promise.all([...escrituras, ...sellados]);
    await sellarPendientes(db);
    expect(await verificarIntegridad(db)).toMatchObject({
      estado: "integra",
      sellados: antes + 20,
      pendientes: 0,
    });
  });

  test("detecta un cambio en los datos, la persona o la fecha, también en lo anterior", async () => {
    const [[fila]] = await db.query("SELECT * FROM auditoria WHERE registro_id = 7");
    for (const [columna, valor] of [
      ["datos_nuevos", '{"ciudad":"Pasto"}'],
      ["usuario_id", null],
      ["creado_en", "2026-01-01 00:00:00"],
      ["accion", "crear"],
    ]) {
      const original = await db.query(
        `SELECT CAST(${columna} AS CHAR) AS v FROM auditoria WHERE id = ?`,
        [fila.id]
      );
      await alterando(
        `UPDATE auditoria SET ${columna} = ? WHERE id = ?`,
        [valor, fila.id],
        () =>
          db.query(`UPDATE auditoria SET ${columna} = ? WHERE id = ?`, [original[0][0].v, fila.id]),
        [["alterado", fila.id]]
      );
    }
    await alterando(
      `UPDATE auditoria SET datos_nuevos = '{"ciudad":"Neiva"}' WHERE id = 1`,
      [],
      () => db.query(`UPDATE auditoria SET datos_nuevos = '{"ciudad":"Cali"}' WHERE id = 1`),
      [["alterado", 1]]
    );
  });

  test("detecta un registro borrado y uno agregado a mano, y no lo sella", async () => {
    const [[fila]] = await db.query(
      `SELECT id, tabla, registro_id, accion, usuario_id, CAST(datos_anteriores AS CHAR) AS antes,
              CAST(datos_nuevos AS CHAR) AS despues, CAST(creado_en AS CHAR) AS creado_en,
              hash_anterior, hash
       FROM auditoria WHERE registro_id = 8`
    );
    const [[siguiente]] = await db.query("SELECT id FROM auditoria WHERE hash_anterior = ?", [
      fila.hash,
    ]);
    await alterando(
      "DELETE FROM auditoria WHERE id = ?",
      [fila.id],
      () =>
        db.query(
          `INSERT INTO auditoria (id, tabla, registro_id, accion, usuario_id, datos_anteriores,
             datos_nuevos, creado_en, hash_anterior, hash) VALUES (?)`,
          [Object.values(fila)]
        ),
      [["eslabon", siguiente.id]]
    );

    const [falso] = await db.query(
      "INSERT INTO auditoria (tabla, registro_id, accion, usuario_id) VALUES ('clientes', 9, 'eliminar', 1)"
    );
    expect(await sellarPendientes(db)).toBe(0);
    expect(await problemas()).toEqual([["ajeno", falso.insertId]]);
    // lo legítimo se sigue sellando
    await auditoria.registrar(db, cambio(40));
    expect(await sellarPendientes(db)).toBe(1);
    await db.query("DELETE FROM auditoria WHERE id = ?", [falso.insertId]);
    expect(await problemas()).toEqual([]);
  });

  test("la cadena sigue íntegra en una copia restaurada", async () => {
    const original = await verificarIntegridad(db);
    const { sql } = await volcarBaseDeDatos(db);
    await servidor.query(`CREATE DATABASE ${BASE_RESTAURADA} DEFAULT CHARSET utf8mb4`);
    // otra zona horaria: la fecha del sello no depende de la sesión
    const copia = await mysql.createConnection(
      conexionA(BASE_RESTAURADA, { multipleStatements: true })
    );
    try {
      await copia.query("SET time_zone = '+09:00'");
      await copia.query(sql);
      expect(await verificarIntegridad(copia)).toEqual(original);
    } finally {
      await copia.end();
    }
  });

  test("el servidor sella solo, sin que nadie lo pida", async () => {
    await auditoria.registrar(db, cambio(50));
    const detener = programarSellado(db, { retrasoInicialMs: 0, cadaMs: 50 });
    try {
      let pendientes = 1;
      for (let i = 0; i < 100 && pendientes > 0; i++) {
        await new Promise((resolver) => setTimeout(resolver, 50));
        ({ pendientes } = await verificarIntegridad(db));
      }
      expect(pendientes).toBe(0);
    } finally {
      detener();
    }
    expect(await problemas()).toEqual([]);
  });

  test("si vacían la tabla, lo dice y no empieza otra cadena", async () => {
    await db.query("DELETE FROM auditoria");
    await auditoria.registrar(db, cambio(60));
    expect(await sellarPendientes(db)).toBe(0);
    expect((await problemas())[0]).toEqual(["sin_inicio", null]);
  });
});

describirSiHayBD("GET /auditoria/integridad (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const u = {};
  const tokens = {};

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    for (const [clave, cargo] of [
      ["gerente", "Gerente General"],
      ["director", "Director de Operaciones y Producción"],
    ]) {
      const correo = `integridad-${clave}-${sufijo}@speal.test`;
      const [r] = await pool.query(
        "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
        [`Integridad ${clave}`, correo, cargo]
      );
      u[clave] = r.insertId;
      tokens[clave] = jwt.sign({ id: r.insertId, correo, rol: "tester" }, process.env.JWT_SECRET, {
        expiresIn: "1h",
      });
    }
    app = crearApp();
  });

  afterAll(async () => {
    await borrarUsuariosConAvisos(pool, Object.values(u));
    await pool.end();
  });

  const pedir = (quien) =>
    request(app)
      .get("/auditoria/integridad")
      .set(quien ? { Authorization: `Bearer ${tokens[quien]}` } : {});

  test("solo la ven el admin y el Gerente General", async () => {
    expect((await pedir(null)).status).toBe(401);
    expect((await pedir("director")).status).toBe(403);
    const r = await pedir("gerente");
    expect(r.status).toBe(200);
    const { integridad } = r.body;
    expect(["integra", "rota"]).toContain(integridad.estado);
    expect(integridad.problemas.length).toBeLessThanOrEqual(20);
    expect(integridad.total_problemas).toBeGreaterThanOrEqual(integridad.problemas.length);
    expect(Object.keys(integridad).sort()).toEqual(
      ["desde", "estado", "pendientes", "problemas", "sellados", "total_problemas"].sort()
    );
  });

  test("lo que escribe la API queda con su huella", async () => {
    const r = await request(app)
      .post("/tareas")
      .set({ Authorization: `Bearer ${tokens.gerente}` })
      .send({ titulo: `Integridad ${sufijo}`, fecha_fin: "2026-12-30" });
    expect(r.status).toBe(201);
    const [[fila]] = await pool.query(
      "SELECT hash, hash_anterior FROM auditoria WHERE tabla = 'tareas' AND registro_id = ?",
      [r.body.tarea.id]
    );
    expect(fila.hash).toMatch(/^[0-9a-f]{64}$/);
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [u.gerente]);
    await pool.query("DELETE FROM tareas WHERE id = ?", [r.body.tarea.id]);
  });
});
