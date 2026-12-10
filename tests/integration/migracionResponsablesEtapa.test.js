const fs = require("fs");
const path = require("path");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// 103 (solo datos, Fase 5 aprobada el 2026-12-10): la fase en la que está cada proyecto activo
// tiene quién responda; si no, el responsable del proyecto, si está activo. Se corre acotada a los
// proyectos de esta prueba.
describirSiHayBD("Migración 103: responsable de la etapa actual", () => {
  let pool;
  const s = sufijoUnico();
  const ids = {};

  const sql = fs
    .readFileSync(
      path.join(__dirname, "..", "..", "migrations", "103_responsables_etapa_actual.sql"),
      "utf8"
    )
    .trim()
    .replace(/;$/, "");
  const correr = () => {
    const lista = [ids.vacio, ids.conOtro, ids.quitado, ids.inactivo, ids.cerrado]
      .map(Number)
      .join(", ");
    return pool.query(sql.replace("ON DUPLICATE KEY", `AND p.id IN (${lista})\nON DUPLICATE KEY`));
  };
  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    return r.insertId;
  }
  const deEtapa = async (proyectoId) =>
    (
      await pool.query(
        `SELECT id, fase, usuario_id FROM proyecto_fase_responsables
         WHERE proyecto_id = ? AND deleted_at IS NULL ORDER BY fase, usuario_id`,
        [proyectoId]
      )
    )[0].map(({ fase, usuario_id }) => [fase, usuario_id]);

  beforeAll(async () => {
    pool = crearPool();
    const usuario = (n, activo) =>
      insertar("usuarios", {
        nombre: `Migración F5 ${n} ${s}`,
        correo: `migracion-f5-${n}-${s}@speal.test`,
        password_hash: "x",
        rol: "tester",
        activo,
      });
    ids.jefe = await usuario("jefe", 1);
    ids.otro = await usuario("otro", 1);
    ids.baja = await usuario("baja", 0);
    ids.cliente = await insertar("clientes", {
      nombre_razon_social: `Cliente MF5 ${s}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `MF5-${s}`,
    });
    const proyecto = (n, estado, responsable = ids.jefe) =>
      insertar("proyectos", {
        codigo_pry: `MF5-${n}-${s}`.slice(0, 20),
        cliente_id: ids.cliente,
        nombre_proyecto: `Migración F5 ${n}`,
        estado,
        responsable_id: responsable,
      });
    // vacio: sin responsables. conOtro: ya tiene a otro en su fase. quitado: el del proyecto fue
    // quitado de la fase (se reactiva). inactivo: responsable inactivo. cerrado: no se toca.
    ids.vacio = await proyecto("V", "diseno");
    ids.conOtro = await proyecto("O", "compras");
    ids.quitado = await proyecto("Q", "produccion");
    ids.inactivo = await proyecto("I", "planeacion", ids.baja);
    ids.cerrado = await proyecto("C", "cerrado");
    await insertar("proyecto_fase_responsables", {
      proyecto_id: ids.conOtro,
      fase: "compras",
      usuario_id: ids.otro,
    });
    ids.filaQuitada = await insertar("proyecto_fase_responsables", {
      proyecto_id: ids.quitado,
      fase: "produccion",
      usuario_id: ids.jefe,
      deleted_at: new Date(),
    });
    // otra fase con responsable: no cuenta para la fase actual
    await insertar("proyecto_fase_responsables", {
      proyecto_id: ids.vacio,
      fase: "compras",
      usuario_id: ids.otro,
    });
    await correr();
  });

  afterAll(async () => {
    const proyectos = [ids.vacio, ids.conOtro, ids.quitado, ids.inactivo, ids.cerrado];
    await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id IN (?)", [
      proyectos,
    ]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id IN (?)", [[ids.jefe, ids.otro, ids.baja]]);
    await pool.end();
  });

  test("pone al responsable del proyecto en la fase actual que no tiene a nadie", async () => {
    expect(await deEtapa(ids.vacio)).toEqual([
      ["compras", ids.otro],
      ["diseno", ids.jefe],
    ]);
  });

  test("no agrega a nadie si la fase ya tiene responsable", async () => {
    expect(await deEtapa(ids.conOtro)).toEqual([["compras", ids.otro]]);
  });

  test("reactiva la asignación quitada en lugar de duplicarla", async () => {
    expect(await deEtapa(ids.quitado)).toEqual([["produccion", ids.jefe]]);
    const [filas] = await pool.query(
      "SELECT id FROM proyecto_fase_responsables WHERE proyecto_id = ?",
      [ids.quitado]
    );
    expect(filas.map((f) => f.id)).toEqual([ids.filaQuitada]);
  });

  test("un responsable inactivo y un proyecto cerrado quedan como estaban", async () => {
    expect(await deEtapa(ids.inactivo)).toEqual([]);
    expect(await deEtapa(ids.cerrado)).toEqual([]);
  });

  test("se puede repetir sin cambiar el resultado", async () => {
    await correr();
    expect(await deEtapa(ids.vacio)).toEqual([
      ["compras", ids.otro],
      ["diseno", ids.jefe],
    ]);
    expect(await deEtapa(ids.conOtro)).toEqual([["compras", ids.otro]]);
    expect(await deEtapa(ids.quitado)).toEqual([["produccion", ids.jefe]]);
  });
});
