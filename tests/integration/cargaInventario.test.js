const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const itemsRepositorio = require("../../src/repositorios/inventarioItemsRepositorio");
const { aBuffer } = require("../../scripts/plantilla-carga-inventario");
const { sufijoUnico } = require("../helpers/unico");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Carga inicial del almacén desde el Excel FO-AM-001 (2026-12-10): revisar sin guardar,
// todo o nada, códigos ya usados, permisos por tipo, kardex y auditoría.
describirSiHayBD("Carga inicial del inventario (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const u = {};
  const tokens = {};

  const PERFILES = {
    almacenista: "Coordinador de Almacén / Almacenista",
    gases: "Coordinador de Inventarios de gases",
    tecnico: "Técnico Mantenimiento y Ensamble",
  };

  const como = (perfil) => ({ Authorization: `Bearer ${tokens[perfil]}` });
  const codigo = (base) => `CI-${base}-${sufijo}`;
  const fila = (base, datos = {}) => ({
    codigo: codigo(base),
    descripcion: `Ítem ${base}`,
    unidad: "und",
    cantidad: 10,
    costo: 1000,
    ...datos,
  });

  const subir = async (ruta, perfil, filasPorTipo, nombre = "inventario.xlsx") =>
    request(app)
      .post(ruta)
      .set(como(perfil))
      .attach("archivo", await aBuffer(filasPorTipo), nombre);
  const revisar = (perfil, filas, nombre) =>
    subir("/inventario/carga-inicial/revision", perfil, filas, nombre);
  const cargar = (perfil, filas, nombre) =>
    subir("/inventario/carga-inicial", perfil, filas, nombre);

  const itemsDeLaPrueba = async () =>
    (
      await pool.query("SELECT * FROM inventario_items WHERE codigo LIKE ? ORDER BY codigo", [
        `CI-%-${sufijo}`,
      ])
    )[0];

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    for (const [clave, cargo] of Object.entries(PERFILES)) {
      const correo = `carga-${clave}-${sufijo}@speal.test`;
      const [r] = await pool.query(
        "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
        [`Carga ${clave} ${sufijo}`, correo, cargo]
      );
      u[clave] = r.insertId;
      tokens[clave] = jwt.sign({ id: u[clave], correo, rol: "tester" }, process.env.JWT_SECRET, {
        expiresIn: "1h",
      });
    }
    app = crearApp();
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    const usuarios = Object.values(u);
    const items = (await itemsDeLaPrueba()).map((i) => i.id);
    if (items.length) {
      await pool.query("DELETE FROM inventario_movimientos WHERE item_id IN (?)", [items]);
      await pool.query("DELETE FROM inventario_items WHERE id IN (?)", [items]);
    }
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  test("revisar y cargar exigen un cargo de almacén y un .xlsx que se pueda leer", async () => {
    const filas = { material: [fila("PERM")] };
    expect((await revisar("tecnico", filas)).status).toBe(403);
    expect((await cargar("tecnico", filas)).status).toBe(403);

    const sinArchivo = await request(app)
      .post("/inventario/carga-inicial/revision")
      .set(como("almacenista"));
    expect(sinArchivo.status).toBe(400);
    expect(sinArchivo.body.error).toMatch(/Adjunta el archivo/);

    const otroFormato = await revisar("almacenista", filas, "inventario.csv");
    expect(otroFormato.status).toBe(400);
    expect(otroFormato.body.error).toMatch(/\.xlsx/);

    const dañado = await request(app)
      .post("/inventario/carga-inicial/revision")
      .set(como("almacenista"))
      .attach("archivo", Buffer.from("no es un excel"), "dañado.xlsx");
    expect(dañado.status).toBe(400);
    expect(dañado.body.error).toMatch(/No se pudo leer el archivo/);
    expect(await itemsDeLaPrueba()).toEqual([]);
  });

  test("revisar no guarda nada y devuelve el resumen, los errores y las advertencias", async () => {
    const r = await revisar("almacenista", {
      material: [
        fila("REV-1"),
        fila("REV-2", { costo: null }),
        fila("REV-1", { descripcion: "Otra" }),
      ],
      gas: [fila("REV-G", { unidad: "cil", cantidad: 4, costo: 95000 })],
    });
    expect(r.status).toBe(200);
    expect(r.body.archivo).toBe("inventario.xlsx");
    expect(r.body.resumen).toEqual({
      items: 4,
      por_tipo: { material: 3, equipo: 0, herramienta: 0, gas: 1 },
      con_existencias: 4,
      valor_total: 10 * 1000 + 10 * 0 + 10 * 1000 + 4 * 95000,
    });
    expect(r.body.errores).toEqual([
      {
        hoja: "MATERIALES",
        fila: 5,
        codigo: codigo("REV-1"),
        mensaje: "El código está repetido (también en MATERIALES, fila 3)",
      },
    ]);
    expect(r.body.advertencias.map((a) => a.codigo)).toEqual([codigo("REV-2")]);
    expect(r.body.filas).toHaveLength(4);
    expect(await itemsDeLaPrueba()).toEqual([]);
  });

  test("un código que ya existe (vivo o eliminado) bloquea la carga: no se guarda nada", async () => {
    const vivo = await itemsRepositorio.crear(pool, {
      tipo: "material",
      codigo: codigo("YA-VIVO"),
      descripcion: "Existente",
      unidad: "und",
      created_by: u.almacenista,
    });
    const eliminado = await itemsRepositorio.crear(pool, {
      tipo: "material",
      codigo: codigo("YA-BORRADO"),
      descripcion: "Eliminado",
      unidad: "und",
      created_by: u.almacenista,
    });
    await pool.query("UPDATE inventario_items SET deleted_at = NOW() WHERE id = ?", [eliminado]);

    const filas = {
      material: [fila("NUEVO-1"), fila("YA-VIVO"), fila("YA-BORRADO")],
    };
    const revision = await revisar("almacenista", filas);
    expect(revision.body.errores.map((e) => [e.codigo, e.mensaje])).toEqual([
      [codigo("YA-VIVO"), "El código ya existe en el almacén"],
      [codigo("YA-BORRADO"), "El código fue de un ítem eliminado: usa otro código"],
    ]);

    const carga = await cargar("almacenista", filas);
    expect(carga.status).toBe(400);
    expect(carga.body.error).toBe(
      "El archivo tiene 2 errores: corrígelos y vuelve a subirlo. No se cargó nada."
    );
    expect(carga.body.detalle.errores).toHaveLength(2);
    expect((await itemsDeLaPrueba()).map((i) => i.id).sort()).toEqual([vivo, eliminado].sort());
  });

  test("carga cada ítem con su entrada 'Carga inicial' al costo, su auditoría y sin avisos", async () => {
    const r = await cargar(
      "almacenista",
      {
        material: [
          fila("OK-1", {
            categoria: "Racores",
            marca: "Legris",
            estado: "Nuevo",
            area: "ALMACEN 2 PISO",
            bloque: "BLOQUE A1",
            nivel: "NIVEL 3",
            stock_minimo: 50,
            cantidad: 12.5,
            costo: 6800,
          }),
          fila("OK-0", { cantidad: 0, costo: null }),
        ],
        herramienta: [fila("OK-H", { cantidad: 2, costo: 1250000 })],
        gas: [fila("OK-G", { unidad: "cil", cantidad: 3, costo: 95000 })],
      },
      "fo-am-001 ficticio.xlsx"
    );
    expect(r.status).toBe(201);
    expect(r.body.resumen).toMatchObject({ items: 4, con_existencias: 3 });
    expect(r.body.items.map((i) => i.codigo)).toEqual([
      codigo("OK-1"),
      codigo("OK-0"),
      codigo("OK-H"),
      codigo("OK-G"),
    ]);

    const items = await itemsDeLaPrueba();
    const de = (base) => items.find((i) => i.codigo === codigo(base));
    expect(de("OK-1")).toMatchObject({
      tipo: "material",
      categoria: "Racores",
      marca: "Legris",
      area: "ALMACEN 2 PISO",
      bloque: "BLOQUE A1",
      nivel: "NIVEL 3",
      stock_minimo: "50.00",
      cantidad: "12.50",
      costo_promedio: "6800.00",
      created_by: u.almacenista,
    });
    expect(de("OK-0")).toMatchObject({ cantidad: "0.00", costo_promedio: "0.00" });
    expect(de("OK-H")).toMatchObject({ tipo: "herramienta", cantidad: "2.00" });
    expect(de("OK-G")).toMatchObject({ tipo: "gas", costo_promedio: "95000.00" });

    const ids = items.map((i) => i.id);
    const [movimientos] = await pool.query(
      "SELECT item_id, tipo, cantidad, costo_unitario, saldo, observaciones FROM inventario_movimientos WHERE item_id IN (?)",
      [ids]
    );
    expect(movimientos).toHaveLength(3); // el de cantidad 0 no tiene entrada
    expect(movimientos.find((m) => m.item_id === de("OK-1").id)).toEqual({
      item_id: de("OK-1").id,
      tipo: "entrada",
      cantidad: "12.50",
      costo_unitario: "6800.00",
      saldo: "12.50",
      observaciones: "Carga inicial (fo-am-001 ficticio.xlsx)",
    });

    const [auditoria] = await pool.query(
      `SELECT tabla, COUNT(*) AS n FROM auditoria
       WHERE usuario_id = ? AND accion = 'crear'
         AND ((tabla = 'inventario_items' AND registro_id IN (?))
           OR (tabla = 'inventario_movimientos' AND registro_id IN
               (SELECT id FROM inventario_movimientos WHERE item_id IN (?))))
       GROUP BY tabla ORDER BY tabla`,
      [u.almacenista, ids, ids]
    );
    expect(auditoria.map((a) => [a.tabla, Number(a.n)])).toEqual([
      ["inventario_items", 4],
      ["inventario_movimientos", 3],
    ]);

    // OK-1 entra bajo su mínimo (12,5 de 50): es el estado inicial, no se avisa.
    const [avisos] = await pool.query(
      "SELECT id FROM notificaciones WHERE tipo = 'stock_minimo' AND enlace LIKE ?",
      [`%item=${de("OK-1").id}`]
    );
    expect(avisos).toEqual([]);

    // Subir el mismo archivo otra vez: todos los códigos ya existen.
    const otraVez = await revisar("almacenista", { material: [fila("OK-1")] });
    expect(otraVez.body.errores[0].mensaje).toBe("El código ya existe en el almacén");
  });

  test("el coordinador de gases solo carga gases", async () => {
    const conMateriales = await revisar("gases", {
      material: [fila("GS-M")],
      gas: [fila("GS-G1", { unidad: "cil" })],
    });
    expect(conMateriales.status).toBe(200);
    expect(conMateriales.body.errores).toEqual([
      {
        hoja: "MATERIALES",
        fila: null,
        codigo: null,
        mensaje: "Solo puedes cargar gases: quita esta hoja o pide a almacén que haga la carga",
      },
    ]);

    const soloGases = await cargar("gases", { gas: [fila("GS-G2", { unidad: "cil" })] });
    expect(soloGases.status).toBe(201);
    expect((await itemsDeLaPrueba()).map((i) => i.codigo)).toContain(codigo("GS-G2"));
    expect((await itemsDeLaPrueba()).map((i) => i.codigo)).not.toContain(codigo("GS-M"));
  });

  test("todo o nada: si algo falla a mitad de la carga, no queda ningún ítem", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {}); // el 500 esperado
    const crear = itemsRepositorio.crear;
    let llamadas = 0;
    jest.spyOn(itemsRepositorio, "crear").mockImplementation(async (...args) => {
      llamadas += 1;
      if (llamadas === 3) throw new Error("falla simulada");
      return crear(...args);
    });
    const r = await cargar("almacenista", {
      equipo: [fila("TX-1"), fila("TX-2"), fila("TX-3")],
    });
    expect(r.status).toBe(500);
    const codigos = (await itemsDeLaPrueba()).map((i) => i.codigo);
    expect(codigos).not.toContain(codigo("TX-1"));
    expect(codigos).not.toContain(codigo("TX-2"));
  });
});
