const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { obtenerActividadesPorFase } = require("../../src/dominio/actividadesCatalogoProyecto");

jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 1 del plan de desconexiones: cada fase exige su documento, el proyecto se devuelve con
// motivo (responsable o Gerente General) y las actividades ligadas a un documento se marcan solas.
describirSiHayBD("Fases del proyecto atadas a documentos (integración)", () => {
  let app;
  let pool;
  const s = sufijoUnico();
  const ids = {};
  const como = (id) => ({
    Authorization: `Bearer ${jwt.sign({ id, rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const cambiarFase = (usuario, estado, observacion) =>
    request(app)
      .patch(`/proyectos/${ids.proyecto}/estado`)
      .set(como(usuario))
      .send({ estado, ...(observacion !== undefined ? { observacion } : {}) });
  const fase = async (usuario) =>
    (await request(app).get(`/proyectos/${ids.proyecto}/fase`).set(como(usuario))).body.fase;
  const actividad = async (descripcion) => {
    const [[fila]] = await pool.query(
      "SELECT * FROM proyecto_actividades WHERE proyecto_id = ? AND descripcion = ? AND deleted_at IS NULL",
      [ids.proyecto, descripcion]
    );
    return fila;
  };

  async function crearUsuario(nombre, cargo) {
    const [r] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
      [nombre, `fase-${nombre.replace(/\s/g, "")}-${s}@speal.test`, cargo]
    );
    return r.insertId;
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    ids.responsable = await crearUsuario("Responsable Fase", "Jefe de Proyectos");
    ids.gerente = await crearUsuario("Gerente Fase", "Gerente General");
    ids.otro = await crearUsuario("Otro Fase", "Jefe de Proyectos");
    const [cliente] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente Fase', 'NIT', ?, ?)`,
      [`FASE-${s}`, ids.responsable]
    );
    ids.cliente = cliente.insertId;
    const [cotizacion] = await pool.query(
      `INSERT INTO cotizaciones (numero_cotizacion, cliente_id, asesor_comercial_id, estado)
       VALUES (?, ?, ?, 'aceptada')`,
      [`COT-F-${s}`, ids.cliente, ids.responsable]
    );
    ids.cotizacion = cotizacion.insertId;
    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto de fases', 'prospecto', ?)`,
      [`PRY-F-${s}`, ids.cliente, ids.responsable]
    );
    ids.proyecto = proyecto.insertId;
    const [expediente] = await pool.query(
      `INSERT INTO expedientes_diseno
         (codigo_expediente, proyecto_id, producto_nombre, modelo, responsable_diseno_id, created_by)
       VALUES (?, ?, 'Planta PSA', ?, ?, ?)`,
      [`EXP-F-${s}`, ids.proyecto, `M-F-${s}`, ids.responsable, ids.responsable]
    );
    ids.expediente = expediente.insertId;
    // El proyecto lleva el modelo del expediente (Fase 3a).
    await pool.query(
      `INSERT INTO proyecto_modelos (proyecto_id, expediente_id, cantidad, created_by)
       VALUES (?, ?, 1, ?)`,
      [ids.proyecto, ids.expediente, ids.responsable]
    );
    app = crearApp();
  });

  afterAll(async () => {
    const personas = [ids.responsable, ids.gerente, ids.otro];
    await pool.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [personas]);
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [personas]);
    await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query(
      "DELETE FROM requisicion_items WHERE requisicion_id IN (SELECT id FROM requisiciones WHERE proyecto_id = ?)",
      [ids.proyecto]
    );
    await pool.query("DELETE FROM requisiciones WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM proyecto_modelos WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM expedientes_diseno WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM cotizaciones WHERE id = ?", [ids.cotizacion]);
    await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id = ?", [
      ids.proyecto,
    ]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id IN (?)", [personas]);
    await pool.end();
  });

  test("pasar a Planeación no exige documento", async () => {
    expect((await cambiarFase(ids.responsable, "planeacion")).status).toBe(200);
    const revisar = await actividad("Revisar cotización / OC / contrato");
    expect(revisar.estado).toBe("pendiente");
  });

  // Decisión del usuario del 2026-12-07: el proyecto ya existe con código y cliente.
  test("las 3 actividades de creación del proyecto quedan completadas solas", async () => {
    for (const descripcion of [
      "Crear proyecto en el sistema",
      "Asignar código del proyecto",
      "Registrar cliente / área solicitante",
    ]) {
      const a = await actividad(descripcion);
      expect(a).toMatchObject({
        estado: "completada",
        documento_tipo: "proyecto",
        documento_id: ids.proyecto,
        completada_por: ids.responsable,
      });
      const [transiciones] = await pool.query(
        "SELECT estado_nuevo FROM transiciones_estado WHERE entidad = 'actividad' AND registro_id = ?",
        [a.id]
      );
      expect(transiciones.map((t) => t.estado_nuevo)).toEqual(["completada"]);
      const [auditadas] = await pool.query(
        "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = 'proyecto_actividades' AND registro_id = ? AND accion = 'actualizar'",
        [a.id]
      );
      expect(auditadas[0].n).toBe(1);
      const reabrir = await request(app)
        .put(`/proyectos/${ids.proyecto}/actividades/${a.id}`)
        .set(como(ids.responsable))
        .send({ estado: "pendiente" });
      expect(reabrir.status).toBe(409);
    }
  });

  test("cada actividad trae dónde se hace", async () => {
    const r = await request(app)
      .get(`/proyectos/${ids.proyecto}/actividades`)
      .set(como(ids.responsable));
    expect(r.status).toBe(200);
    const porNombre = (d) => r.body.actividades.find((a) => a.descripcion === d);
    expect(porNombre("Definir línea de negocio").destino).toEqual({
      tipo: "campo",
      texto: "Ir a Línea de negocio",
      enlace: `#/proyectos/${ids.proyecto}?pestana=datos&resaltar=linea_negocio`,
      seMarcaSola: false,
    });
    expect(porNombre("Revisar cotización / OC / contrato").destino).toMatchObject({
      texto: "Ir a Cotizaciones del proyecto",
      enlace: `#/proyectos/${ids.proyecto}?pestana=datos&resaltar=cotizaciones`,
      seMarcaSola: true,
    });
    expect(porNombre("Programar reunión de apertura").destino).toBeNull();
  });

  test("pasar a Diseño sin cotización aceptada se bloquea con lo que falta", async () => {
    const r = await cambiarFase(ids.responsable, "diseno");
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/cotización aceptada/);
    expect(r.body.faltantes).toEqual([
      expect.objectContaining({
        clave: "cotizacion_aceptada",
        accion: { texto: expect.any(String), enlace: `#/proyectos/${ids.proyecto}` },
      }),
    ]);
    const info = await fase(ids.responsable);
    expect(info).toMatchObject({ actual: "planeacion", siguiente: "diseno" });
    expect(info.faltantes.map((f) => f.clave)).toEqual(["cotizacion_aceptada"]);
  });

  test("la actividad no se completa a mano sin su documento", async () => {
    const revisar = await actividad("Revisar cotización / OC / contrato");
    const r = await request(app)
      .put(`/proyectos/${ids.proyecto}/actividades/${revisar.id}`)
      .set(como(ids.responsable))
      .send({ estado: "completada" });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/se marca sola/);
    const renombrar = await request(app)
      .put(`/proyectos/${ids.proyecto}/actividades/${revisar.id}`)
      .set(como(ids.responsable))
      .send({ descripcion: "Otra cosa" });
    expect(renombrar.status).toBe(409);
  });

  test("ligar la cotización aceptada completa su actividad y deja pasar a Diseño", async () => {
    const r = await request(app)
      .put(`/proyectos/${ids.proyecto}`)
      .set(como(ids.responsable))
      .send({ cotizacion_id: ids.cotizacion });
    expect(r.status).toBe(200);
    const revisar = await actividad("Revisar cotización / OC / contrato");
    expect(revisar).toMatchObject({
      estado: "completada",
      documento_tipo: "cotizacion",
      documento_id: ids.cotizacion,
      completada_por: ids.responsable,
    });
    // reabrirla mientras exista la cotización no se deja
    const reabrir = await request(app)
      .put(`/proyectos/${ids.proyecto}/actividades/${revisar.id}`)
      .set(como(ids.responsable))
      .send({ estado: "pendiente" });
    expect(reabrir.status).toBe(409);

    expect((await fase(ids.responsable)).faltantes).toEqual([]);
    expect((await cambiarFase(ids.responsable, "diseno")).status).toBe(200);
  });

  test("aprobar el expediente marca su actividad y deja pasar a Compras", async () => {
    expect((await cambiarFase(ids.responsable, "compras")).body.faltantes[0].clave).toBe(
      "expediente_liberado"
    );
    const r = await request(app)
      .patch(`/expedientes-diseno/${ids.expediente}/estado`)
      .set(como(ids.gerente))
      .send({ estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" });
    expect(r.status).toBe(200);
    expect(await actividad("Liberar información para compras")).toMatchObject({
      estado: "completada",
      documento_tipo: "expediente_diseno",
      documento_id: ids.expediente,
    });
    // Con el expediente liberado, "Crear requisición" lleva a llenarla desde su BOM.
    const lista = await request(app)
      .get(`/proyectos/${ids.proyecto}/actividades`)
      .set(como(ids.responsable));
    const porNombre = (d) => lista.body.actividades.find((a) => a.descripcion === d);
    expect(porNombre("Crear requisición de materiales").destino.enlace).toBe(
      `#/requisiciones/nuevo?proyecto=${ids.proyecto}&bom=1`
    );
    expect(porNombre("Elaborar planos").destino.enlace).toBe(
      `#/expedientes-diseno/${ids.expediente}?paso=salidas`
    );
  });

  test("crear la requisición marca su actividad", async () => {
    const r = await request(app)
      .post("/requisiciones")
      .set(como(ids.responsable))
      .send({
        numero_requisicion: `REQ-F-${s}`,
        proyecto_id: ids.proyecto,
        procedencia: "nacional",
        items: [{ descripcion: "Válvula", cantidad: 1, unidad: "und" }],
      });
    expect(r.status).toBe(201);
    expect(await actividad("Crear requisición de materiales")).toMatchObject({
      estado: "completada",
      documento_tipo: "requisicion",
      documento_id: r.body.requisicion.id,
    });
    expect((await cambiarFase(ids.responsable, "compras")).status).toBe(200);
    // Producción exige una orden de compra aprobada
    const produccion = await cambiarFase(ids.responsable, "produccion");
    expect(produccion.status).toBe(409);
    expect(produccion.body.faltantes[0].clave).toBe("oc_aprobada");
  });

  test("devolver a una fase anterior exige motivo y ser responsable o Gerente General", async () => {
    expect((await fase(ids.otro)).puede_retroceder).toBe(false);
    expect((await fase(ids.otro)).anteriores).toEqual([]);
    expect((await fase(ids.gerente)).anteriores).toEqual(["prospecto", "planeacion", "diseno"]);

    expect((await cambiarFase(ids.otro, "diseno", "Cambio de alcance")).status).toBe(403);
    expect((await cambiarFase(ids.responsable, "diseno")).status).toBe(400);
    expect((await cambiarFase(ids.responsable, "diseno", "   ")).status).toBe(400);

    const r = await cambiarFase(ids.responsable, "diseno", "El cliente cambió el caudal");
    expect(r.status).toBe(200);
    expect(r.body.proyecto.estado).toBe("diseno");

    const [[auditoria]] = await pool.query(
      `SELECT datos_nuevos FROM auditoria
       WHERE tabla = 'proyectos' AND registro_id = ? ORDER BY id DESC LIMIT 1`,
      [ids.proyecto]
    );
    const nuevos =
      typeof auditoria.datos_nuevos === "string"
        ? JSON.parse(auditoria.datos_nuevos)
        : auditoria.datos_nuevos;
    expect(nuevos.observacion).toBe("El cliente cambió el caudal");
    const [transiciones] = await pool.query(
      "SELECT estado_anterior, estado_nuevo FROM transiciones_estado WHERE entidad = 'proyecto' AND registro_id = ? ORDER BY id",
      [ids.proyecto]
    );
    expect(transiciones.at(-1)).toEqual({ estado_anterior: "compras", estado_nuevo: "diseno" });
    const [avisos] = await pool.query(
      "SELECT mensaje FROM notificaciones WHERE usuario_id = ? AND tipo = 'proyecto_cambio_fase'",
      [ids.responsable]
    );
    expect(avisos.map((a) => a.mensaje)).toContainEqual(
      expect.stringContaining('volvió a la fase "Diseño": El cliente cambió el caudal')
    );
  });

  test("al volver a avanzar no se duplican actividades y el Gerente General también devuelve", async () => {
    expect((await cambiarFase(ids.responsable, "compras")).status).toBe(200);
    const [filas] = await pool.query(
      "SELECT fase, COUNT(*) AS n FROM proyecto_actividades WHERE proyecto_id = ? AND origen = 'plantilla' GROUP BY fase",
      [ids.proyecto]
    );
    const porFase = Object.fromEntries(filas.map((f) => [f.fase, Number(f.n)]));
    ["planeacion", "diseno", "compras"].forEach((f) =>
      expect(porFase[f]).toBe(obtenerActividadesPorFase(f).length)
    );
    expect((await cambiarFase(ids.gerente, "planeacion", "Revisar alcance")).status).toBe(200);
  });

  test("cerrado y cancelado no se devuelven", async () => {
    expect((await cambiarFase(ids.gerente, "cancelado")).status).toBe(200);
    const r = await cambiarFase(ids.gerente, "planeacion", "Reabrir");
    expect(r.status).toBe(409);
  });
});
