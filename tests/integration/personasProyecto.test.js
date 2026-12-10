const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { obtenerTableroGeneral } = require("../../src/servicios/tableroGeneral");
const { sufijoUnico } = require("../helpers/unico");
const { documentosHasta, borrarDocumentos } = require("../helpers/fase");

jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 5 (decisiones del 2026-12-10): la etapa a la que entra un proyecto tiene quién responda,
// el equipo oculto se retiró y no se borran clientes ni proyectos que dejen datos huérfanos.
describirSiHayBD("Personas y datos del proyecto (Fase 5, integración)", () => {
  const PASSWORD = "ClaveSegura123";
  const s = sufijoUnico();
  const ids = { proyectos: [], clientes: [], cotizaciones: [], equipos: [], docs: [] };
  let app;
  let pool;

  const como = (id) => ({
    Authorization: `Bearer ${jwt.sign({ id, rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    return r.insertId;
  }
  const usuario = async (nombre, activo = 1) =>
    insertar("usuarios", {
      nombre: `${nombre} ${s}`,
      correo: `f5-${nombre.replace(/\s/g, "")}-${s}@speal.test`.toLowerCase(),
      password_hash: await bcrypt.hash(PASSWORD, 4),
      rol: "tester",
      cargo: "Jefe de Proyectos",
      activo,
    });
  const cliente = async (n) => {
    const id = await insertar("clientes", {
      nombre_razon_social: `Cliente F5 ${n} ${s}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `F5${n}-${s}`,
      created_by: ids.jefe,
    });
    ids.clientes.push(id);
    return id;
  };
  const proyecto = async (n, datos = {}) => {
    const id = await insertar("proyectos", {
      codigo_pry: `F5${n}-${s}`.slice(0, 20),
      cliente_id: ids.cliente,
      nombre_proyecto: `Proyecto F5 ${n}`,
      estado: "prospecto",
      responsable_id: ids.jefe,
      ...datos,
    });
    ids.proyectos.push(id);
    return id;
  };
  const cotizacion = async (n, clienteId, datos = {}) => {
    const id = await insertar("cotizaciones", {
      numero_cotizacion: `COT-F5${n}-${s}`.slice(0, 20),
      cliente_id: clienteId,
      asesor_comercial_id: ids.jefe,
      estado: "aceptada",
      created_by: ids.jefe,
      ...datos,
    });
    ids.cotizaciones.push(id);
    return id;
  };
  const responsables = async (proyectoId) =>
    (await request(app).get(`/proyectos/${proyectoId}/fase-responsables`).set(como(ids.jefe))).body
      .responsables;
  const deFase = async (proyectoId, fase) =>
    (await responsables(proyectoId)).filter((r) => r.fase === fase).map((r) => r.usuario_id);
  const cambiarFase = (proyectoId, estado, quien = ids.jefe, observacion) =>
    request(app)
      .patch(`/proyectos/${proyectoId}/estado`)
      .set(como(quien))
      .send(observacion ? { estado, observacion } : { estado });

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    ids.jefe = await usuario("Jefe");
    ids.ana = await usuario("Ana");
    ids.mia = await usuario("Mia");
    ids.inactivo = await usuario("Inactivo", 0);
    ids.cliente = await cliente("A");
    app = crearApp();
  });

  afterAll(async () => {
    const personas = [ids.jefe, ids.ana, ids.mia, ids.inactivo];
    const proyectos = ids.proyectos.length ? ids.proyectos : [0];
    await pool.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [personas]);
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [personas]);
    await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id IN (?)", [
      proyectos,
    ]);
    await pool.query("DELETE FROM proyecto_equipo WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [proyectos]);
    for (const docs of ids.docs) await borrarDocumentos(pool, docs);
    if (ids.equipos.length) await pool.query("DELETE FROM equipos WHERE id IN (?)", [ids.equipos]);
    await pool.query("UPDATE proyectos SET cotizacion_id = NULL WHERE id IN (?)", [proyectos]);
    if (ids.cotizaciones.length) {
      await pool.query("DELETE FROM cotizaciones WHERE id IN (?)", [ids.cotizaciones]);
    }
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id IN (?)", [ids.clientes]);
    await pool.query("DELETE FROM usuarios WHERE id IN (?)", [personas]);
    await pool.end();
  });

  describe("responsables por etapa por omisión", () => {
    test("crear un proyecto pone a su responsable en la etapa inicial, con auditoría", async () => {
      const r = await request(app)
        .post("/proyectos")
        .set(como(ids.jefe))
        .send({
          cliente_id: ids.cliente,
          responsable_id: ids.ana,
          nombre_proyecto: `Proyecto F5 creado ${s}`,
        });
      expect(r.status).toBe(201);
      const id = r.body.proyecto.id;
      ids.proyectos.push(id);
      expect(r.body.proyecto.estado).toBe("prospecto");
      const lista = await responsables(id);
      expect(lista.map((x) => [x.fase, x.usuario_id])).toEqual([["prospecto", ids.ana]]);
      const [auditoria] = await pool.query(
        "SELECT accion, usuario_id FROM auditoria WHERE tabla = 'proyecto_fase_responsables' AND registro_id = ?",
        [lista[0].id]
      );
      expect(auditoria).toEqual([{ accion: "crear", usuario_id: ids.jefe }]);
    });

    test("pasar a una fase sin responsables pone al del proyecto; con responsables, no agrega", async () => {
      ids.pFases = await proyecto("FASES");
      expect(await deFase(ids.pFases, "prospecto")).toEqual([]); // creado por SQL, de antes
      expect((await cambiarFase(ids.pFases, "planeacion")).status).toBe(200);
      expect(await deFase(ids.pFases, "planeacion")).toEqual([ids.jefe]);

      const asignar = await request(app)
        .post(`/proyectos/${ids.pFases}/fase-responsables`)
        .set(como(ids.jefe))
        .send({ fase: "diseno", usuario_id: ids.ana });
      expect(asignar.status).toBe(201);
      ids.docs.push(await documentosHasta(pool, ids.pFases, "diseno"));
      expect((await cambiarFase(ids.pFases, "diseno")).status).toBe(200);
      expect(await deFase(ids.pFases, "diseno")).toEqual([ids.ana]);
    });

    test("el último responsable de la etapa actual no se quita (409); el de otra etapa sí", async () => {
      const lista = await responsables(ids.pFases);
      const deDiseno = lista.find((x) => x.fase === "diseno");
      const quitarDiseno = await request(app)
        .delete(`/proyectos/${ids.pFases}/fase-responsables/${deDiseno.id}`)
        .set(como(ids.jefe));
      expect(quitarDiseno.status).toBe(409);
      expect(quitarDiseno.body.error).toMatch(/Asigna otro antes de quitarlo/);

      const dePlaneacion = lista.find((x) => x.fase === "planeacion");
      const quitarPlaneacion = await request(app)
        .delete(`/proyectos/${ids.pFases}/fase-responsables/${dePlaneacion.id}`)
        .set(como(ids.jefe));
      expect(quitarPlaneacion.status).toBe(204);
      expect(await deFase(ids.pFases, "planeacion")).toEqual([]);
      ids.responsablePlaneacion = dePlaneacion.id;
    });

    test("con otro responsable en la etapa actual, sí se puede quitar uno", async () => {
      const asignar = await request(app)
        .post(`/proyectos/${ids.pFases}/fase-responsables`)
        .set(como(ids.jefe))
        .send({ fase: "diseno", usuario_id: ids.mia });
      expect(asignar.status).toBe(201);
      const quitar = await request(app)
        .delete(`/proyectos/${ids.pFases}/fase-responsables/${asignar.body.responsable.id}`)
        .set(como(ids.jefe));
      expect(quitar.status).toBe(204);
      expect(await deFase(ids.pFases, "diseno")).toEqual([ids.ana]);
    });

    test("devolver a una fase sin responsables vuelve a poner al del proyecto", async () => {
      const r = await cambiarFase(ids.pFases, "planeacion", ids.jefe, "Falta el alcance");
      expect(r.status).toBe(200);
      const lista = await responsables(ids.pFases);
      const dePlaneacion = lista.filter((x) => x.fase === "planeacion");
      expect(dePlaneacion.map((x) => x.usuario_id)).toEqual([ids.jefe]);
      // se reactiva la misma fila
      expect(dePlaneacion[0].id).toBe(ids.responsablePlaneacion);
    });

    test("con el responsable del proyecto inactivo, la etapa queda sin responsable y no bloquea", async () => {
      const id = await proyecto("INACT", { responsable_id: ids.inactivo });
      expect((await cambiarFase(id, "planeacion")).status).toBe(200);
      expect(await deFase(id, "planeacion")).toEqual([]);
    });
  });

  describe("equipo oculto retirado", () => {
    test("las rutas del equipo ya no existen", async () => {
      const id = ids.pFases;
      expect((await request(app).get(`/proyectos/${id}/equipo`).set(como(ids.jefe))).status).toBe(
        404
      );
      const agregar = await request(app)
        .post(`/proyectos/${id}/equipo`)
        .set(como(ids.jefe))
        .send({ usuario_id: ids.mia, rol_en_proyecto: "Apoyo" });
      expect(agregar.status).toBe(404);
    });

    test("estar en el equipo oculto ya no muestra el proyecto en Inicio", async () => {
      const id = await proyecto("EQUIPO");
      await insertar("proyecto_equipo", {
        proyecto_id: id,
        usuario_id: ids.mia,
        rol_en_proyecto: "Apoyo",
      });
      const tablero = await obtenerTableroGeneral(pool, ids.mia);
      expect(tablero.proyectos.map((p) => p.id)).not.toContain(id);
      // el responsable del proyecto sí lo ve
      const delJefe = await obtenerTableroGeneral(pool, ids.jefe);
      expect(delJefe.proyectos.map((p) => p.id)).toContain(id);
    });
  });

  describe("borrar sin dejar datos huérfanos", () => {
    const borrarCliente = (id) => request(app).delete(`/clientes/${id}`).set(como(ids.jefe));

    test("un cliente con proyectos, cotizaciones o equipos no se elimina (409, con la lista)", async () => {
      const conProyecto = await cliente("P");
      await proyecto("CLI", { cliente_id: conProyecto });
      const r = await borrarCliente(conProyecto);
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/no se puede eliminar porque tiene 1 proyectos/);
      expect(r.body.detalle.documentos).toEqual({ proyectos: 1, cotizaciones: 0, equipos: 0 });

      const conCotizacion = await cliente("Q");
      await cotizacion("Q", conCotizacion, { estado: "borrador" });
      expect((await borrarCliente(conCotizacion)).body.detalle.documentos).toEqual({
        proyectos: 0,
        cotizaciones: 1,
        equipos: 0,
      });

      // equipo histórico a nombre del cliente, en un proyecto de otro cliente
      const conEquipo = await cliente("E");
      const deOtroCliente = await proyecto("EQ");
      ids.equipos.push(
        await insertar("equipos", {
          numero_serie: `SN-F5-${s}`,
          cliente_id: conEquipo,
          proyecto_id: deOtroCliente,
          descripcion: "Planta histórica",
          origen: "historico",
        })
      );
      const conEquipoR = await borrarCliente(conEquipo);
      expect(conEquipoR.status).toBe(409);
      expect(conEquipoR.body.detalle.documentos.equipos).toBe(1);

      const [vivos] = await pool.query(
        "SELECT COUNT(*) AS n FROM clientes WHERE id IN (?) AND deleted_at IS NULL",
        [[conProyecto, conCotizacion, conEquipo]]
      );
      expect(vivos[0].n).toBe(3);
    });

    test("un cliente sin documentos sí se elimina", async () => {
      const libre = await cliente("L");
      expect((await borrarCliente(libre)).status).toBe(204);
    });

    test("eliminar un proyecto deja sin proyecto sus cotizaciones, con auditoría", async () => {
      const origen = await cotizacion("O", ids.cliente);
      const adicional = await cotizacion("D", ids.cliente);
      const id = await proyecto("BORRAR", { cotizacion_id: origen });
      await pool.query("UPDATE cotizaciones SET proyecto_id = ? WHERE id IN (?)", [
        id,
        [origen, adicional],
      ]);

      const r = await request(app)
        .delete(`/proyectos/${id}`)
        .set(como(ids.jefe))
        .send({ password: PASSWORD, justificacion: "Creado por error" });
      expect(r.status).toBe(204);

      const [cotizaciones] = await pool.query(
        "SELECT id, proyecto_id FROM cotizaciones WHERE id IN (?) ORDER BY id",
        [[origen, adicional]]
      );
      expect(cotizaciones).toEqual([
        { id: origen, proyecto_id: null },
        { id: adicional, proyecto_id: null },
      ]);
      const [auditoria] = await pool.query(
        `SELECT registro_id FROM auditoria
         WHERE tabla = 'cotizaciones' AND accion = 'actualizar' AND usuario_id = ?
           AND registro_id IN (?) ORDER BY registro_id`,
        [ids.jefe, [origen, adicional]]
      );
      expect(auditoria.map((a) => a.registro_id)).toEqual([origen, adicional]);

      // la cotización liberada se puede ligar a otro proyecto del cliente
      const otro = await proyecto("OTRO", { estado: "planeacion" });
      const ligar = await request(app)
        .post(`/proyectos/${otro}/cotizaciones`)
        .set(como(ids.jefe))
        .send({ cotizacion_id: adicional });
      expect(ligar.status).toBe(200);
    });
  });
});
