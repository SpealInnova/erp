const fs = require("fs");
const path = require("path");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

const CREACION = [
  "Crear proyecto en el sistema",
  "Asignar código del proyecto",
  "Registrar cliente / área solicitante",
];

// 074 y 075 (solo datos, aprobadas el 2026-12-07): las 3 actividades de creación que siguen
// abiertas en proyectos activos quedan completadas con su transición. Se corren acotadas a los
// proyectos de esta prueba para no tocar los datos de las demás pruebas.
describirSiHayBD("Migraciones 074 y 075: actividades de creación del proyecto", () => {
  let pool;
  const s = sufijoUnico();
  const ids = {};

  const sqlDe = (archivo, proyectos) => {
    const sql = fs
      .readFileSync(path.join(__dirname, "..", "..", "migrations", archivo), "utf8")
      .trim()
      .replace(/;$/, "");
    return `${sql} AND p.id IN (${proyectos.map(Number).join(", ")})`;
  };
  const correr = async () => {
    const proyectos = [ids.activo, ids.cancelado];
    await pool.query(sqlDe("074_transiciones_actividades_creacion.sql", proyectos));
    await pool.query(sqlDe("075_actividades_creacion_proyecto.sql", proyectos));
  };
  const actividades = async (proyectoId) => {
    const [filas] = await pool.query(
      "SELECT * FROM proyecto_actividades WHERE proyecto_id = ? ORDER BY orden",
      [proyectoId]
    );
    return filas;
  };
  const transiciones = async (proyectoId) => {
    const [filas] = await pool.query(
      "SELECT registro_id, estado_anterior, estado_nuevo, usuario_id FROM transiciones_estado WHERE proyecto_id = ?",
      [proyectoId]
    );
    return filas;
  };

  async function proyectoCon(estado) {
    const [p] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto migración 075', ?, ?)`,
      [`PRY-M${estado.slice(0, 2)}-${s}`, ids.cliente, estado, ids.usuario]
    );
    const filas = [
      ...CREACION.map((d, i) => [
        p.insertId,
        "planeacion",
        "Creación del proyecto",
        d,
        i + 1,
        "plantilla",
        i === 1 ? "en_curso" : "pendiente",
      ]),
      // Una manual con el mismo nombre y otra de plantilla distinta no se tocan.
      [p.insertId, "planeacion", "General", CREACION[0], 0, "manual", "pendiente"],
      [
        p.insertId,
        "planeacion",
        "Revisión inicial",
        "Revisar alcance técnico",
        8,
        "plantilla",
        "pendiente",
      ],
    ];
    await pool.query(
      `INSERT INTO proyecto_actividades (proyecto_id, fase, categoria, descripcion, orden, origen, estado)
       VALUES ?`,
      [filas]
    );
    return p.insertId;
  }

  beforeAll(async () => {
    pool = crearPool();
    const [u] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, activo) VALUES ('Migración 075', ?, 'x', 'tester', 1)",
      [`mig075-${s}@speal.test`]
    );
    ids.usuario = u.insertId;
    const [c] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente migración 075', 'NIT', ?, ?)`,
      [`MIG075-${s}`, ids.usuario]
    );
    ids.cliente = c.insertId;
    ids.activo = await proyectoCon("diseno");
    ids.cancelado = await proyectoCon("cancelado");
  });

  afterAll(async () => {
    const proyectos = [ids.activo, ids.cancelado];
    await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  test("completa las 3 de plantilla del proyecto activo, con su transición", async () => {
    await correr();
    const filas = await actividades(ids.activo);
    const creacion = filas.filter(
      (a) => a.origen === "plantilla" && CREACION.includes(a.descripcion)
    );
    expect(creacion).toHaveLength(3);
    creacion.forEach((a) => {
      expect(a).toMatchObject({
        estado: "completada",
        documento_tipo: "proyecto",
        documento_id: ids.activo,
      });
      expect(a.completada_en).not.toBeNull();
    });
    expect(filas.find((a) => a.origen === "manual").estado).toBe("pendiente");
    expect(filas.find((a) => a.descripcion === "Revisar alcance técnico").estado).toBe("pendiente");

    const t = await transiciones(ids.activo);
    expect(t).toHaveLength(3);
    expect(t.map((x) => x.estado_anterior).sort()).toEqual(["en_curso", "pendiente", "pendiente"]);
    t.forEach((x) => expect(x).toMatchObject({ estado_nuevo: "completada", usuario_id: null }));
  });

  test("no toca los proyectos cancelados", async () => {
    const filas = await actividades(ids.cancelado);
    expect(filas.filter((a) => a.estado === "completada")).toEqual([]);
    expect(await transiciones(ids.cancelado)).toEqual([]);
  });

  test("se puede repetir sin efecto", async () => {
    await correr();
    expect(await transiciones(ids.activo)).toHaveLength(3);
  });
});
