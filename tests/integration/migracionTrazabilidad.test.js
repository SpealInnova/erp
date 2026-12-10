const fs = require("fs");
const path = require("path");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// 087, 089, 091 y 094 (solo datos, Fase 3b aprobada el 2026-12-09): lo ya pedido de la BOM y
// los equipos con expediente quedan en la versión 1; cada verificación se liga al requisito
// con el mismo nombre y cada transferencia toma el área de la lista cuando el texto coincide.
// Se corren acotadas a los registros de esta prueba para no tocar los de las demás.
describirSiHayBD("Migraciones 087, 089, 091 y 094: trazabilidad del diseño", () => {
  let pool;
  const s = sufijoUnico();
  const ids = {};

  const sqlDe = (archivo) =>
    fs
      .readFileSync(path.join(__dirname, "..", "..", "migrations", archivo), "utf8")
      .trim()
      .replace(/;$/, "");
  const correr = async () => {
    const expedientes = [ids.e1, ids.e2].map(Number).join(", ");
    await pool.query(
      `${sqlDe("087_requisicion_items_version_existentes.sql")} AND requisicion_id = ${Number(ids.req)}`
    );
    await pool.query(
      `${sqlDe("089_equipos_version_existentes.sql")} AND proyecto_id = ${Number(ids.p)}`
    );
    await pool.query(
      `${sqlDe("091_verificaciones_requisito_existentes.sql")} AND v.expediente_id IN (${expedientes})`
    );
    await pool.query(
      `${sqlDe("094_transferencias_area_existentes.sql")} AND expediente_id IN (${expedientes})`
    );
  };

  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    return r.insertId;
  }
  const expediente = (n) =>
    insertar("expedientes_diseno", {
      codigo_expediente: `EXP-MT${n}-${s}`,
      proyecto_id: ids.p,
      producto_nombre: "Planta PSA",
      modelo: `MT${n}-${s}`,
      responsable_diseno_id: ids.usuario,
    });
  const requisito = (expedienteId, texto, datos = {}) =>
    insertar("requisitos_entrada", { expediente_id: expedienteId, requisito: texto, ...datos });
  const verificacion = (texto, datos = {}) =>
    insertar("verificaciones", { expediente_id: ids.e1, requisito_verificado: texto, ...datos });
  const transferencia = (texto, datos = {}) =>
    insertar("transferencias", {
      expediente_id: ids.e1,
      elemento_transferido: "Planos",
      area_receptora: texto,
      responsable_id: ids.usuario,
      ...datos,
    });
  const linea = (datos) =>
    insertar("requisicion_items", {
      requisicion_id: ids.req,
      descripcion: "Válvula",
      cantidad: 1,
      unidad: "und",
      ...datos,
    });
  const equipo = (n, datos) =>
    insertar("equipos", {
      numero_serie: `SN-MT${n}-${s}`,
      cliente_id: ids.cliente,
      proyecto_id: ids.p,
      descripcion: "Planta PSA",
      ...datos,
    });
  const valor = async (tabla, campo, id) =>
    (await pool.query(`SELECT ${campo} AS v FROM ${tabla} WHERE id = ?`, [id]))[0][0].v;

  beforeAll(async () => {
    pool = crearPool();
    ids.usuario = await insertar("usuarios", {
      nombre: "Migración trazabilidad",
      correo: `mig-traza-${s}@speal.test`,
      password_hash: "x",
      rol: "tester",
      activo: 1,
    });
    ids.cliente = await insertar("clientes", {
      nombre_razon_social: "Cliente migración trazabilidad",
      tipo_identificacion: "NIT",
      numero_identificacion: `MIGTRZ-${s}`,
      created_by: ids.usuario,
    });
    ids.p = await insertar("proyectos", {
      codigo_pry: `PRY-MT-${s}`,
      cliente_id: ids.cliente,
      nombre_proyecto: "Migración trazabilidad",
      estado: "produccion",
      responsable_id: ids.usuario,
    });
    ids.e1 = await expediente(1);
    ids.e2 = await expediente(2);

    // 091: requisitos del expediente 1 (uno repetido y uno eliminado) y uno del expediente 2.
    ids.presion = await requisito(ids.e1, "Presión de salida");
    ids.caudal = await requisito(ids.e1, "Caudal mínimo");
    await requisito(ids.e1, "Caudal mínimo");
    await requisito(ids.e1, "Ruido", { deleted_at: new Date() });
    await requisito(ids.e2, "Temperatura");
    ids.vPresion = await verificacion("  presion de SALIDA ");
    ids.vCaudal = await verificacion("Caudal mínimo");
    ids.vRuido = await verificacion("Ruido");
    ids.vAjena = await verificacion("Temperatura");
    ids.vLigada = await verificacion("Presión de salida", { requisito_id: ids.caudal });

    // 094: textos anteriores del área.
    ids.tProduccion = await transferencia("Producción");
    ids.tAlmacen = await transferencia("  almacen ");
    ids.tLogistica = await transferencia("Logística");
    ids.tVacia = await transferencia("");
    ids.tConArea = await transferencia("Compras", { area: "calidad" });

    // 087: una línea de la BOM, una fuera de ella y una que ya tiene versión.
    const bom = await insertar("bom_items", {
      expediente_id: ids.e1,
      descripcion: "Válvula",
      unidad: "und",
      cantidad: 1,
    });
    ids.req = await insertar("requisiciones", {
      numero_requisicion: `REQ-MT-${s}`,
      proyecto_id: ids.p,
      solicitante_id: ids.usuario,
      procedencia: "nacional",
    });
    ids.lBom = await linea({ bom_item_id: bom });
    ids.lSuelta = await linea({});
    ids.lV2 = await linea({ bom_item_id: bom, version_diseno: 2 });

    // 089: un equipo del expediente, uno histórico y uno que ya tiene versión.
    ids.qExp = await equipo(1, { expediente_id: ids.e1, origen: "expediente" });
    ids.qHist = await equipo(2, { origen: "historico" });
    ids.qV3 = await equipo(3, { expediente_id: ids.e1, origen: "expediente", version_diseno: 3 });

    await correr();
  });

  afterAll(async () => {
    const expedientes = [ids.e1, ids.e2];
    await pool.query("DELETE FROM requisicion_items WHERE requisicion_id = ?", [ids.req]);
    await pool.query("DELETE FROM requisiciones WHERE id = ?", [ids.req]);
    await pool.query("DELETE FROM bom_items WHERE expediente_id IN (?)", [expedientes]);
    await pool.query("DELETE FROM equipos WHERE proyecto_id = ?", [ids.p]);
    await pool.query("DELETE FROM transferencias WHERE expediente_id IN (?)", [expedientes]);
    await pool.query("DELETE FROM verificaciones WHERE expediente_id IN (?)", [expedientes]);
    await pool.query("DELETE FROM requisitos_entrada WHERE expediente_id IN (?)", [expedientes]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [expedientes]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.p]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  test("087: lo ya pedido de la BOM queda en la versión 1", async () => {
    expect(await valor("requisicion_items", "version_diseno", ids.lBom)).toBe(1);
    expect(await valor("requisicion_items", "version_diseno", ids.lSuelta)).toBeNull();
    expect(await valor("requisicion_items", "version_diseno", ids.lV2)).toBe(2);
  });

  test("089: los equipos con expediente quedan en la versión 1", async () => {
    expect(await valor("equipos", "version_diseno", ids.qExp)).toBe(1);
    expect(await valor("equipos", "version_diseno", ids.qHist)).toBeNull();
    expect(await valor("equipos", "version_diseno", ids.qV3)).toBe(3);
  });

  test("091: liga por nombre sin mayúsculas, tildes ni espacios; lo demás queda por revisar", async () => {
    const requisitoDe = (id) => valor("verificaciones", "requisito_id", id);
    expect(await requisitoDe(ids.vPresion)).toBe(ids.presion);
    expect(await requisitoDe(ids.vCaudal)).toBe(ids.caudal); // el primero de los repetidos
    expect(await requisitoDe(ids.vRuido)).toBeNull(); // requisito eliminado
    expect(await requisitoDe(ids.vAjena)).toBeNull(); // es de otro expediente
    expect(await requisitoDe(ids.vLigada)).toBe(ids.caudal); // ya ligada: no cambia
  });

  test("094: toma el área de la lista cuando el texto coincide y conserva el texto", async () => {
    const areaDe = (id) => valor("transferencias", "area", id);
    expect(await areaDe(ids.tProduccion)).toBe("produccion");
    expect(await areaDe(ids.tAlmacen)).toBe("almacen");
    expect(await areaDe(ids.tLogistica)).toBeNull();
    expect(await areaDe(ids.tVacia)).toBeNull();
    expect(await areaDe(ids.tConArea)).toBe("calidad");
    expect(await valor("transferencias", "area_receptora", ids.tProduccion)).toBe("Producción");
  });

  test("se pueden repetir sin efecto", async () => {
    await correr();
    expect(await valor("requisicion_items", "version_diseno", ids.lBom)).toBe(1);
    expect(await valor("equipos", "version_diseno", ids.qV3)).toBe(3);
    expect(await valor("verificaciones", "requisito_id", ids.vPresion)).toBe(ids.presion);
    expect(await valor("transferencias", "area", ids.tLogistica)).toBeNull();
  });
});
