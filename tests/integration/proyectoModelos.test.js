const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarCompras } = require("../helpers/compras");
const { borrarBom } = require("../helpers/bom");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// "Equipos a fabricar" (Fase 3a): el expediente es del modelo y se reutiliza; el proyecto
// dice cuántos equipos de cada modelo lleva; cada equipo tiene su serial y su prueba FAT;
// la BOM se pide por proyecto (cantidad por equipo × sus equipos).
describirSiHayBD("Modelos del proyecto, equipos y FAT (integración)", () => {
  let app;
  let pool;
  const s = sufijoUnico();
  const u = {};
  const ids = { requisiciones: [], expedientes: [], equipos: [] };
  const modelo = `PSA-${s}`;

  const PERFILES = {
    gerente: "Gerente General",
    diseno: "Jefe de I+D+i",
    proyectos: "Jefe de Proyectos",
  };
  const como = (perfil) => ({
    Authorization: `Bearer ${jwt.sign({ id: u[perfil], rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const api = {
    get: (ruta, perfil = "proyectos") => request(app).get(ruta).set(como(perfil)),
    post: (ruta, datos, perfil = "proyectos") =>
      request(app).post(ruta).set(como(perfil)).send(datos),
    put: (ruta, datos, perfil = "proyectos") =>
      request(app).put(ruta).set(como(perfil)).send(datos),
    patch: (ruta, datos, perfil = "proyectos") =>
      request(app).patch(ruta).set(como(perfil)).send(datos),
    del: (ruta, perfil = "proyectos") => request(app).delete(ruta).set(como(perfil)),
  };
  const modelosDe = (proyectoId) => `/proyectos/${proyectoId}/modelos`;
  const lineaDe = async (proyectoId) =>
    (await api.get(modelosDe(proyectoId))).body.modelos.find(
      (m) => m.expediente_id === ids.expediente
    );
  const auditoriaDe = async (tabla, registroId) =>
    (
      await pool.query(
        "SELECT accion FROM auditoria WHERE tabla = ? AND registro_id = ? ORDER BY id",
        [tabla, registroId]
      )
    )[0].map((a) => a.accion);

  let numeroReq = 0;
  async function crearRequisicion(proyectoId, items) {
    numeroReq += 1;
    const r = await api.post("/requisiciones", {
      numero_requisicion: `RM${numeroReq}-${s}`.slice(0, 20),
      proyecto_id: proyectoId,
      procedencia: "nacional",
      items,
    });
    if (r.status === 201) ids.requisiciones.push(r.body.requisicion.id);
    return r;
  }
  async function registrarEquipo(proyectoId, lineaId, numeroSerie) {
    const r = await api.post(`${modelosDe(proyectoId)}/${lineaId}/equipos`, {
      numero_serie: numeroSerie,
      fecha_fabricacion: "2026-12-01",
    });
    if (r.status === 201) ids.equipos.push(r.body.equipo.id);
    return r;
  }
  // Fase 7b: la FAT se registra con el protocolo del expediente y el ERP calcula el resultado:
  // "conforme" responde todo "si"; "no_conforme" deja el primer criterio en "no". Sin protocolo
  // (equipo inexistente o histórico) se manda un criterio cualquiera para llegar al servicio.
  async function registrarFat(equipoId, resultado, datos = {}) {
    const protocolo = await api.get(`/equipos/${equipoId}/fat/protocolo`);
    const criterios =
      protocolo.status === 200
        ? protocolo.body.criterios.map((c, i) => ({
            origen: c.origen,
            origen_id: c.origen_id,
            valor_medido: "Medido",
            cumple: resultado === "no_conforme" && i === 0 ? "no" : "si",
          }))
        : [{ origen: "requisito", origen_id: 1, valor_medido: "Medido", cumple: "si" }];
    return api.post(`/equipos/${equipoId}/fat`, {
      fecha: "2026-12-05",
      responsable_id: u.proyectos,
      criterios,
      ...datos,
    });
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    const q = (sql, p) => pool.query(sql, p).then(([r]) => r);
    for (const [clave, cargo] of Object.entries(PERFILES)) {
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`Modelos ${clave} ${s}`, `modelos-${clave}-${s}@speal.test`, cargo]
        )
      ).insertId;
    }
    ids.cliente = (
      await q(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
         VALUES (?, 'NIT', ?, ?)`,
        [`Cliente modelos ${s}`, `MOD-${s}`, u.proyectos]
      )
    ).insertId;
    const proyecto = async (codigo, estado) =>
      (
        await q(
          `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
           VALUES (?, ?, ?, ?, ?)`,
          [`${codigo}-${s}`, ids.cliente, `${codigo} ${s}`, estado, u.proyectos]
        )
      ).insertId;
    // A: donde se diseña el modelo. B: lo reutiliza con 2 equipos, ya en Producción.
    ids.proyectoA = await proyecto("PMA", "diseno");
    ids.proyectoB = await proyecto("PMB", "produccion");
    ids.cerrado = await proyecto("PMC", "cerrado");
    // Un expediente rechazado no se agrega a ningún proyecto.
    ids.rechazado = (
      await q(
        `INSERT INTO expedientes_diseno
           (codigo_expediente, proyecto_id, producto_nombre, modelo, responsable_diseno_id, estado_liberacion)
         VALUES (?, ?, 'Descartado', ?, ?, 'rechazado')`,
        [`EXP-R-${s}`, ids.proyectoA, `R-${s}`, u.diseno]
      )
    ).insertId;
    ids.expedientes.push(ids.rechazado);
    app = crearApp();
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    const proyectos = [ids.proyectoA, ids.proyectoB, ids.cerrado];
    await borrarCompras(pool, ids.requisiciones, []);
    if (ids.equipos.length) {
      await pool.query(
        `DELETE c FROM pruebas_fat_criterios c JOIN pruebas_fat f ON f.id = c.prueba_fat_id
          WHERE f.equipo_id IN (?)`,
        [ids.equipos]
      );
      await pool.query("DELETE FROM pruebas_fat WHERE equipo_id IN (?)", [ids.equipos]);
    }
    await pool.query("DELETE FROM equipos WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyecto_modelos WHERE proyecto_id IN (?)", [proyectos]);
    if (ids.expedientes.length) {
      await pool.query("DELETE FROM requisitos_entrada WHERE expediente_id IN (?)", [
        ids.expedientes,
      ]);
      await pool.query("DELETE FROM validaciones WHERE expediente_id IN (?)", [ids.expedientes]);
    }
    await borrarBom(pool, ids.expedientes);
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id IN (?)", [
      proyectos,
    ]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  test("sin sesión no se ven ni se agregan modelos (401)", async () => {
    expect((await request(app).get(modelosDe(ids.proyectoA))).status).toBe(401);
    expect((await request(app).post(modelosDe(ids.proyectoA)).send({})).status).toBe(401);
  });

  describe("el expediente es del modelo", () => {
    test("diseñar un modelo nuevo lo agrega al proyecto con 1 equipo", async () => {
      const r = await api.post(
        "/expedientes-diseno",
        {
          proyecto_id: ids.proyectoA,
          producto_nombre: "Planta PSA 30",
          modelo,
          responsable_diseno_id: u.diseno,
        },
        "gerente"
      );
      expect(r.status).toBe(201);
      ids.expediente = r.body.expediente.id;
      ids.expedientes.push(ids.expediente);
      const lista = await api.get(modelosDe(ids.proyectoA));
      expect(lista.status).toBe(200);
      expect(lista.body.modelos).toHaveLength(1);
      expect(lista.body.modelos[0]).toMatchObject({
        expediente_id: ids.expediente,
        cantidad: 1,
        registrados: 0,
        faltan: 1,
        liberado: false,
        equipos: [],
      });
      ids.lineaA = lista.body.modelos[0].id;
      // Los hechos de las fases traen el documento que los respalda (null si falta).
      expect(lista.body.hechos).toEqual({
        expediente_liberado: null,
        equipo: null,
        fat_conforme: null,
      });
      expect(await auditoriaDe("proyecto_modelos", ids.lineaA)).toEqual(["crear"]);
    });

    test("otro expediente del mismo modelo da 409 y enlaza el existente", async () => {
      const r = await api.post(
        "/expedientes-diseno",
        {
          proyecto_id: ids.proyectoB,
          producto_nombre: "Planta PSA 30",
          modelo: ` ${modelo.toLowerCase()} `,
          responsable_diseno_id: u.diseno,
        },
        "gerente"
      );
      expect(r.status).toBe(409);
      expect(r.body.expediente).toMatchObject({ id: ids.expediente });
      expect(r.body.error).toMatch(/Equipos a fabricar/);
    });

    test("un modelo sin liberar no registra equipos (409)", async () => {
      const r = await registrarEquipo(ids.proyectoA, ids.lineaA, `SN-PA-${s}`);
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/liberad/);
    });

    test("la BOM se arma en el expediente pendiente y se libera", async () => {
      const linea = await api.post(
        `/expedientes-diseno/${ids.expediente}/bom`,
        { descripcion: `Tamiz ${s}`, unidad: "kg", cantidad: 3 },
        "diseno"
      );
      expect(linea.status).toBe(201);
      ids.lineaBom = linea.body.linea.id;
      const liberar = await api.patch(
        `/expedientes-diseno/${ids.expediente}/estado`,
        { estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" },
        "gerente"
      );
      expect(liberar.status).toBe(200);
      const lista = await api.get(modelosDe(ids.proyectoA));
      expect(lista.body.modelos[0].liberado).toBe(true);
      expect(lista.body.hechos.expediente_liberado).toBe(ids.expediente);
    });
  });

  describe("otro proyecto reutiliza el modelo", () => {
    test("se agrega con su cantidad; repetido, rechazado o inexistente no", async () => {
      const r = await api.post(modelosDe(ids.proyectoB), {
        expediente_id: ids.expediente,
        cantidad: 3,
      });
      expect(r.status).toBe(201);
      ids.lineaB = r.body.modelo.id;
      expect(r.body.modelo).toMatchObject({ expediente_id: ids.expediente, cantidad: 3 });
      expect(await auditoriaDe("proyecto_modelos", ids.lineaB)).toEqual(["crear"]);

      const repetido = await api.post(modelosDe(ids.proyectoB), {
        expediente_id: ids.expediente,
      });
      expect(repetido.status).toBe(409);
      expect(repetido.body.error).toMatch(/cambia su cantidad/);
      expect(
        (await api.post(modelosDe(ids.proyectoB), { expediente_id: ids.rechazado })).status
      ).toBe(409);
      expect((await api.post(modelosDe(ids.proyectoB), { expediente_id: 999999999 })).status).toBe(
        404
      );
      expect((await api.post(modelosDe(ids.proyectoB), { cantidad: 1 })).status).toBe(400);
    });

    test("un proyecto cerrado no agrega modelos (400)", async () => {
      const r = await api.post(modelosDe(ids.cerrado), { expediente_id: ids.expediente });
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/elige un proyecto activo/);
    });

    test("una línea de otro proyecto no se cambia por esta ruta (404)", async () => {
      const r = await api.put(`${modelosDe(ids.proyectoA)}/${ids.lineaB}`, { cantidad: 2 });
      expect(r.status).toBe(404);
    });

    test("cada proyecto pide su BOM: cantidad por equipo × sus equipos", async () => {
      const bomB = await api.get(`/proyectos/${ids.proyectoB}/bom`);
      expect(bomB.status).toBe(200);
      expect(bomB.body.lineas.find((l) => l.id === ids.lineaBom)).toMatchObject({
        equipos: 3,
        requerido: 9,
        por_pedir: 9,
      });
      const demas = await crearRequisicion(ids.proyectoB, [
        { bom_item_id: ids.lineaBom, cantidad: 10 },
      ]);
      expect(demas.status).toBe(409);
      expect(
        (await crearRequisicion(ids.proyectoB, [{ bom_item_id: ids.lineaBom, cantidad: 6 }])).status
      ).toBe(201);
      // Lo que pidió B no se le descuenta a A (1 equipo × 3).
      const a = await crearRequisicion(ids.proyectoA, [{ bom_item_id: ids.lineaBom, cantidad: 3 }]);
      expect(a.status).toBe(201);
      // En el expediente, lo pedido y lo que falta se ven por proyecto.
      const bomExp = await api.get(`/expedientes-diseno/${ids.expediente}/bom`, "diseno");
      const linea = bomExp.body.lineas.find((l) => l.id === ids.lineaBom);
      expect(linea).toMatchObject({ pedido: 9, requerido: 12, por_pedir: 3 });
      const porProyecto = Object.fromEntries(
        linea.por_proyecto.map((p) => [p.proyecto_id, [p.equipos, p.pedido, p.por_pedir]])
      );
      expect(porProyecto).toEqual({ [ids.proyectoA]: [1, 3, 0], [ids.proyectoB]: [3, 6, 3] });
    });

    test("un modelo con compras de su BOM no se quita (409)", async () => {
      expect((await api.del(`${modelosDe(ids.proyectoA)}/${ids.lineaA}`)).status).toBe(409);
    });
  });

  describe("equipos y FAT", () => {
    test("se registran equipos hasta la cantidad, con serial único", async () => {
      const primero = await registrarEquipo(ids.proyectoB, ids.lineaB, `SN-PB1-${s}`);
      expect(primero.status).toBe(201);
      expect(primero.body.equipo).toMatchObject({
        numero_serie: `SN-PB1-${s}`,
        proyecto_id: ids.proyectoB,
        expediente_id: ids.expediente,
        cliente_id: ids.cliente,
        modelo,
        origen: "expediente",
        version_diseno: 1, // Fase 3b: la versión del diseño con la que se fabricó
        version_vigente: 1,
      });
      expect(await auditoriaDe("equipos", primero.body.equipo.id)).toEqual(["crear"]);
      const repetido = await registrarEquipo(ids.proyectoB, ids.lineaB, `SN-PB1-${s}`);
      expect(repetido.status).toBe(409);
      expect((await registrarEquipo(ids.proyectoB, ids.lineaB, "")).status).toBe(400);
    });

    test("la cantidad no baja de los equipos registrados", async () => {
      const ruta = `${modelosDe(ids.proyectoB)}/${ids.lineaB}`;
      expect((await api.put(ruta, { cantidad: 0 })).status).toBe(400);
      // Con 1 registrado, pasa de 3 a 2; a 1 también, pero se deja en 2.
      const r = await api.put(ruta, { cantidad: 2 });
      expect(r.status).toBe(200);
      expect(r.body.modelo.cantidad).toBe(2);
      expect(await auditoriaDe("proyecto_modelos", ids.lineaB)).toEqual(["crear", "actualizar"]);
    });

    test("sin todos los equipos no pasa a Calidad/FAT", async () => {
      const r = await api.patch(`/proyectos/${ids.proyectoB}/estado`, { estado: "calidad_fat" });
      expect(r.status).toBe(409);
      expect(r.body.faltantes[0].clave).toBe("equipo");
    });

    test("dos registros a la vez no pasan la cantidad", async () => {
      const [a, b] = await Promise.all([
        registrarEquipo(ids.proyectoB, ids.lineaB, `SN-PB2-${s}`),
        registrarEquipo(ids.proyectoB, ids.lineaB, `SN-PB3-${s}`),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      const ruta = `${modelosDe(ids.proyectoB)}/${ids.lineaB}`;
      const bajar = await api.put(ruta, { cantidad: 1 });
      expect(bajar.status).toBe(409);
      expect(bajar.body.error).toMatch(/2/);
      expect((await api.del(ruta)).status).toBe(409);
      const linea = await lineaDe(ids.proyectoB);
      expect(linea).toMatchObject({ cantidad: 2, registrados: 2, faltan: 0 });
      expect(linea.equipos.map((e) => e.fat)).toEqual([null, null]);
    });

    test("con todos los equipos pasa a Calidad/FAT", async () => {
      const r = await api.patch(`/proyectos/${ids.proyectoB}/estado`, { estado: "calidad_fat" });
      expect(r.status).toBe(200);
    });

    test("la FAT se registra por equipo; cuenta la última", async () => {
      const [uno, dos] = ids.equipos;
      // Fase 7b: el protocolo sale de los requisitos y las validaciones del expediente (el de
      // la prueba se liberó con restricciones, sin ellos).
      await pool.query(
        `INSERT INTO requisitos_entrada (expediente_id, requisito, valor, criterio_aceptacion)
         VALUES (?, 'Pureza de oxígeno', '93 %', 'Entre 90 y 96 %')`,
        [ids.expediente]
      );
      await pool.query(
        `INSERT INTO validaciones (expediente_id, aspecto_validado, criterio_aceptacion)
         VALUES (?, 'Operación continua 24 h', 'Sin fallas')`,
        [ids.expediente]
      );
      expect((await registrarFat(uno, "conforme", { responsable_id: 999999999 })).status).toBe(400);
      expect((await registrarFat(uno, "conforme", { criterios: [] })).status).toBe(400);
      expect((await registrarFat(999999999, "conforme")).status).toBe(404);

      const r = await registrarFat(uno, "conforme", { observaciones: "Caudal y pureza OK" });
      expect(r.status).toBe(201);
      expect(r.body.fat).toMatchObject({ equipo_id: uno, resultado: "conforme" });
      expect(await auditoriaDe("pruebas_fat", r.body.fat.id)).toEqual(["crear"]);
      expect((await registrarFat(dos, "no_conforme")).status).toBe(201);

      const sinFat = await api.patch(`/proyectos/${ids.proyectoB}/estado`, {
        estado: "logistica",
      });
      expect(sinFat.status).toBe(409);
      expect(sinFat.body.faltantes[0].clave).toBe("fat_conforme");

      // Repetir la prueba es otra FAT; la última es la que cuenta.
      expect((await registrarFat(dos, "conforme")).status).toBe(201);
      const linea = await lineaDe(ids.proyectoB);
      expect(linea.equipos.map((e) => [e.fat.resultado, e.pruebas_fat])).toEqual([
        ["conforme", 1],
        ["conforme", 2],
      ]);
      expect(linea.fat_conformes).toBe(2);
      const ficha = await api.get(`/equipos/${dos}`);
      expect(ficha.body.equipo.historial_fat).toHaveLength(2);
    });

    test("la FAT conforme marca su actividad y deja pasar a Logística", async () => {
      const [[actividad]] = await pool.query(
        `SELECT estado, documento_tipo FROM proyecto_actividades
          WHERE proyecto_id = ? AND descripcion = 'Aprobar prueba FAT' AND deleted_at IS NULL`,
        [ids.proyectoB]
      );
      expect(actividad).toMatchObject({ estado: "completada", documento_tipo: "equipo" });
      const r = await api.patch(`/proyectos/${ids.proyectoB}/estado`, { estado: "logistica" });
      expect(r.status).toBe(200);
    });

    test("un equipo histórico no lleva FAT (409)", async () => {
      const [h] = await pool.query(
        `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, descripcion, origen)
         VALUES (?, ?, ?, 'Equipo histórico', 'historico')`,
        [`SN-H-${s}`, ids.cliente, ids.proyectoB]
      );
      ids.equipos.push(h.insertId);
      expect((await registrarFat(h.insertId, "conforme")).status).toBe(409);
    });
  });

  test("un modelo sin equipos ni compras se quita y se puede volver a agregar", async () => {
    const r = await api.post(modelosDe(ids.proyectoA), { expediente_id: ids.rechazado });
    expect(r.status).toBe(409);
    // A se queda sin compras: se borra su requisición y la línea se quita.
    const [reqA] = ids.requisiciones.slice(-1);
    expect((await api.del(`/requisiciones/${reqA}`)).status).toBe(204);
    expect((await api.del(`${modelosDe(ids.proyectoA)}/${ids.lineaA}`)).status).toBe(204);
    expect(await auditoriaDe("proyecto_modelos", ids.lineaA)).toEqual(["crear", "eliminar"]);
    expect((await api.get(modelosDe(ids.proyectoA))).body.modelos).toEqual([]);
    const otraVez = await api.post(modelosDe(ids.proyectoA), { expediente_id: ids.expediente });
    expect(otraVez.status).toBe(201);
  });
});
