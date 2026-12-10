const { crearPool } = require("../../src/config/db");
const { inventariar } = require("../../scripts/inventariar-datos");
const { esSoloLectura } = require("../../scripts/desconexiones/lectura");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Inventario de datos (Fase 5): solo lee, clasifica cada registro (también por lo que lo
// contiene) y no saca correos ni números de identificación.
describirSiHayBD("inventario de datos", () => {
  const s = sufijoUnico();
  const creados = [];
  const ids = {};
  let pool;
  let inventario;

  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    creados.push([tabla, r.insertId]);
    return r.insertId;
  }
  const leer = async (sql, parametros) => {
    if (!esSoloLectura(sql)) throw new Error(`no es de lectura: ${sql}`);
    const [filas] = await pool.query(sql, parametros);
    return filas;
  };
  const registro = (tabla, id) =>
    inventario.tablas.find((t) => t.tabla === tabla).registros.find((r) => r.id === id);

  beforeAll(async () => {
    pool = crearPool();
    ids.usuario = await insertar("usuarios", {
      nombre: `Inventario ${s}`,
      correo: `inventario-e2e-${s}@speal.test`,
      password_hash: "x",
      rol: "tester",
    });
    const cliente = (nombre, identificacion) =>
      insertar("clientes", {
        nombre_razon_social: nombre,
        tipo_identificacion: "NIT",
        numero_identificacion: identificacion,
        contacto_email: `contacto-${s}@cliente.co`,
        created_by: ids.usuario,
      });
    const proyecto = (codigo, clienteId) =>
      insertar("proyectos", {
        codigo_pry: codigo,
        cliente_id: clienteId,
        nombre_proyecto: `Planta de oxígeno ${s}`,
        responsable_id: ids.usuario,
      });
    ids.clienteF = await cliente(`[Ficticio] Hospital de pruebas ${s}`, `FIC-${s}`);
    ids.clienteP = await cliente(`Clínica demo ${s}`, `DEM-${s}`);
    ids.clienteR = await cliente(`Hospital San Rafael ${s}`, `NIT-${s}`);
    ids.proyectoF = await proyecto(`INV-F-${s}`, ids.clienteF);
    ids.proyectoP = await proyecto(`INV-P-${s}`, ids.clienteP);
    ids.proyectoR = await proyecto(`INV-R-${s}`, ids.clienteR);
    ids.item = await insertar("inventario_items", {
      tipo: "material",
      codigo: `FIC-INV-${s}`,
      descripcion: "Válvula",
      unidad: "und",
      created_by: ids.usuario,
    });
    inventario = await inventariar(leer);
  });

  afterAll(async () => {
    for (const [tabla, id] of creados.reverse()) {
      await pool.query(`DELETE FROM ${tabla} WHERE id = ?`, [id]);
    }
    await pool.end();
  });

  test("clasifica cada registro y lo heredan los que contiene", () => {
    expect(registro("clientes", ids.clienteF).clase).toBe("ficticio");
    expect(registro("proyectos", ids.proyectoF).clase).toBe("ficticio");
    expect(registro("clientes", ids.clienteP).clase).toBe("prueba");
    expect(registro("proyectos", ids.proyectoP).clase).toBe("prueba");
    expect(registro("clientes", ids.clienteR).clase).toBe("posible_real");
    expect(registro("proyectos", ids.proyectoR).clase).toBe("posible_real");
    expect(registro("inventario_items", ids.item).clase).toBe("ficticio");
    expect(registro("usuarios", ids.usuario).clase).toBe("prueba");
  });

  test("da código, nombre, quién y cuándo", () => {
    expect(registro("proyectos", ids.proyectoR)).toEqual({
      id: ids.proyectoR,
      codigo: `INV-R-${s}`,
      nombre: `Planta de oxígeno ${s}`,
      detalle: "prospecto",
      persona: `Inventario ${s}`,
      creado_en: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      clase: "posible_real",
    });
    expect(registro("clientes", ids.clienteR).codigo).toBe(`#${ids.clienteR}`);
  });

  test("el resumen cuenta por clase", () => {
    inventario.tablas.forEach((t) => {
      expect(t.resumen.ficticio + t.resumen.prueba + t.resumen.posible_real).toBe(t.total);
    });
  });

  test("no saca correos ni números de identificación", () => {
    const texto = JSON.stringify(inventario);
    expect(texto).not.toContain(`NIT-${s}`);
    expect(texto).not.toContain(`contacto-${s}@cliente.co`);
    expect(texto).not.toContain(`inventario-e2e-${s}@speal.test`);
    expect(texto).not.toContain('"marcas"');
  });
});
