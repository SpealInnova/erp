const fs = require("fs");
const path = require("path");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// 077, 081 y 083 (solo datos, Fase 3a aprobada el 2026-12-09): cada expediente queda como
// modelo de su proyecto, el serial del expediente entra al registro de equipos y, en los
// proyectos que ya pasaron Calidad/FAT, la validación conforme da la FAT de cada equipo.
// Se corren acotadas a los proyectos de esta prueba para no tocar los datos de las demás.
describirSiHayBD("Migraciones 077, 081 y 083: expediente por modelo", () => {
  let pool;
  const s = sufijoUnico();
  const ids = {};
  const serial = (n) => `SN-MM${n}-${s}`;

  const sqlDe = (archivo) =>
    fs
      .readFileSync(path.join(__dirname, "..", "..", "migrations", archivo), "utf8")
      .trim()
      .replace(/;$/, "");
  const correr = async () => {
    const filtro = `AND p.id IN (${[ids.p1, ids.p2, ids.p3].map(Number).join(", ")})`;
    await pool.query(`${sqlDe("077_proyecto_modelos_desde_expedientes.sql")} ${filtro}`);
    await pool.query(`${sqlDe("081_equipos_desde_expedientes.sql")} ${filtro}`);
    await pool.query(
      sqlDe("083_pruebas_fat_desde_validaciones.sql").replace("GROUP BY", `${filtro} GROUP BY`)
    );
  };
  const lineas = async (proyectoId) =>
    (
      await pool.query(
        "SELECT expediente_id, cantidad FROM proyecto_modelos WHERE proyecto_id = ? AND deleted_at IS NULL",
        [proyectoId]
      )
    )[0];
  const equipos = async (proyectoId) =>
    (
      await pool.query("SELECT * FROM equipos WHERE proyecto_id = ? ORDER BY numero_serie", [
        proyectoId,
      ])
    )[0];
  const fats = async (proyectoId) =>
    (
      await pool.query(
        `SELECT f.* FROM pruebas_fat f JOIN equipos q ON q.id = f.equipo_id
          WHERE q.proyecto_id = ?`,
        [proyectoId]
      )
    )[0];

  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    return r.insertId;
  }
  const proyecto = (n, estado) =>
    insertar("proyectos", {
      codigo_pry: `PRY-MM${n}-${s}`,
      cliente_id: ids.cliente,
      nombre_proyecto: `Migración modelos ${n}`,
      estado,
      responsable_id: ids.usuario,
    });
  const expediente = (n, proyectoId, datos = {}) =>
    insertar("expedientes_diseno", {
      codigo_expediente: `EXP-MM${n}-${s}`,
      proyecto_id: proyectoId,
      producto_nombre: "Planta PSA",
      modelo: `MM${n}-${s}`,
      responsable_diseno_id: ids.usuario,
      ...datos,
    });
  const validacion = (expedienteId, resultado) =>
    insertar("validaciones", { expediente_id: expedienteId, aspecto_validado: "Uso", resultado });

  beforeAll(async () => {
    pool = crearPool();
    ids.usuario = await insertar("usuarios", {
      nombre: "Migración modelos",
      correo: `mig-modelos-${s}@speal.test`,
      password_hash: "x",
      rol: "tester",
      activo: 1,
    });
    ids.cliente = await insertar("clientes", {
      nombre_razon_social: "Cliente migración modelos",
      tipo_identificacion: "NIT",
      numero_identificacion: `MIGMOD-${s}`,
      created_by: ids.usuario,
    });
    // P1: ya en Logística, serial solo en el expediente y validación conforme.
    ids.p1 = await proyecto(1, "logistica");
    ids.e1 = await expediente(1, ids.p1, { numero_serie: serial(1) });
    await validacion(ids.e1, "Sí");
    // P2: en Producción, con 2 equipos ya registrados (uno con el serial del expediente)
    // y validación conforme: no recibe FAT porque no ha pasado Calidad/FAT.
    ids.p2 = await proyecto(2, "produccion");
    ids.e2 = await expediente(2, ids.p2, { numero_serie: serial("2A") });
    for (const n of ["2A", "2B"]) {
      await insertar("equipos", {
        numero_serie: serial(n),
        cliente_id: ids.cliente,
        proyecto_id: ids.p2,
        expediente_id: ids.e2,
        descripcion: "Planta PSA",
        origen: "expediente",
      });
    }
    await validacion(ids.e2, "Conforme");
    // P3: en Seguimiento, con el expediente eliminado y una validación no conforme.
    ids.p3 = await proyecto(3, "seguimiento");
    ids.e3 = await expediente(3, ids.p3, {
      numero_serie: serial(3),
      deleted_at: new Date(),
    });
    ids.e3b = await expediente("3B", ids.p3);
    await insertar("equipos", {
      numero_serie: serial("3B"),
      cliente_id: ids.cliente,
      proyecto_id: ids.p3,
      expediente_id: ids.e3b,
      descripcion: "Planta PSA",
      origen: "expediente",
    });
    await validacion(ids.e3b, "No conforme");
    await correr();
  });

  afterAll(async () => {
    const proyectos = [ids.p1, ids.p2, ids.p3];
    const expedientes = [ids.e1, ids.e2, ids.e3, ids.e3b];
    await pool.query(
      "DELETE f FROM pruebas_fat f JOIN equipos q ON q.id = f.equipo_id WHERE q.proyecto_id IN (?)",
      [proyectos]
    );
    await pool.query("DELETE FROM equipos WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM validaciones WHERE expediente_id IN (?)", [expedientes]);
    await pool.query("DELETE FROM proyecto_modelos WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [expedientes]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  test("077: cada expediente vigente es un modelo de su proyecto, con sus equipos", async () => {
    expect(await lineas(ids.p1)).toEqual([{ expediente_id: ids.e1, cantidad: 1 }]);
    expect(await lineas(ids.p2)).toEqual([{ expediente_id: ids.e2, cantidad: 2 }]);
    // El expediente eliminado no entra.
    expect(await lineas(ids.p3)).toEqual([{ expediente_id: ids.e3b, cantidad: 1 }]);
  });

  test("081: el serial del expediente entra al registro de equipos, sin repetir", async () => {
    const p1 = await equipos(ids.p1);
    expect(p1).toHaveLength(1);
    expect(p1[0]).toMatchObject({
      numero_serie: serial(1),
      cliente_id: ids.cliente,
      expediente_id: ids.e1,
      descripcion: "Planta PSA",
      modelo: `MM1-${s}`,
      origen: "expediente",
    });
    expect((await equipos(ids.p2)).map((e) => e.numero_serie)).toEqual([
      serial("2A"),
      serial("2B"),
    ]);
    expect((await equipos(ids.p3)).map((e) => e.numero_serie)).toEqual([serial("3B")]);
  });

  test("083: FAT conforme solo después de Calidad/FAT y con validación conforme", async () => {
    const p1 = await fats(ids.p1);
    expect(p1).toHaveLength(1);
    expect(p1[0]).toMatchObject({ resultado: "conforme", responsable_id: ids.usuario });
    expect(p1[0].observaciones).toMatch(/Tomada de la validación del expediente EXP-MM1/);
    expect(await fats(ids.p2)).toEqual([]);
    expect(await fats(ids.p3)).toEqual([]);
  });

  test("se pueden repetir sin efecto", async () => {
    await correr();
    expect(await lineas(ids.p2)).toHaveLength(1);
    expect(await equipos(ids.p1)).toHaveLength(1);
    expect(await fats(ids.p1)).toHaveLength(1);
  });
});
