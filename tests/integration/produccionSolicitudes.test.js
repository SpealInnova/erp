const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { sufijoUnico } = require("../helpers/unico");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../src/servicios/archivosDrive", () => ({
  subirArchivo: jest.fn().mockResolvedValue({
    driveFileId: "fake-drive-id",
    driveEnlace: "https://drive.google.com/file/d/fake-drive-id/view",
  }),
  crearCarpeta: jest.fn().mockResolvedValue({ id: "fake-folder-id" }),
  descargarArchivo: jest.fn().mockResolvedValue(Buffer.from("soporte-de-prueba")),
}));

const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const jornada = require("../../src/dominio/jornadaLaboral");
const { generarAvisosReanudacion } = require("../../src/servicios/avisosProduccion");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

const HORA_MS = 60 * 60 * 1000;

// Fase 8a-3: el operario reporta atrasos, avisa que no estará y pide corregir su tiempo; los
// supervisores (o el responsable de la etapa) deciden: aplazar, reasignar, suspender hasta una
// fecha o rechazar. Las ausencias las gestionan también Talento Humano y SST.
describirSiHayBD("Atrasos, ausencias y correcciones de tiempo (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const ids = { usuarios: [] };
  const act = {};
  const hoy = jornada.hoyClave();
  const dentroDe = (dias) => jornada.sumarDias(hoy, dias);
  const uuid = () => crypto.randomUUID();

  const como = (usuarioId) => ({
    Authorization: `Bearer ${jwt.sign({ id: usuarioId, rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const post = (ruta, usuarioId, datos = {}) =>
    request(app).post(ruta).set(como(usuarioId)).send(datos);
  const get = (ruta, usuarioId) => request(app).get(ruta).set(como(usuarioId));

  async function crearUsuario(clave, cargo) {
    const [r] = await pool.query(
      `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
       VALUES (?, ?, 'x', 'tester', ?, 1)`,
      [`Sol ${clave} ${sufijo}`, `sol-${clave}-${sufijo}@speal.test`, cargo]
    );
    ids[clave] = r.insertId;
    ids.usuarios.push(r.insertId);
  }

  async function crearActividad(descripcion, { responsable = ids.operario, fechaFin } = {}) {
    const [r] = await pool.query(
      `INSERT INTO proyecto_actividades
         (proyecto_id, fase, categoria, descripcion, orden, origen, estado, fecha_inicio,
          fecha_fin, responsable_id, tiempo_estimado_min)
       VALUES (?, 'produccion', 'Producción', ?, 1, 'manual', 'pendiente', ?, ?, ?, 240)`,
      [ids.proyecto, `${descripcion} ${sufijo}`, hoy, fechaFin || dentroDe(3), responsable]
    );
    return r.insertId;
  }

  const atraso = (actividadId, datos = {}, usuarioId = ids.operario) =>
    post(`/produccion/mis-tareas/${actividadId}/atrasos`, usuarioId, {
      causa: "proveedor",
      fecha_fin_propuesta: dentroDe(6),
      justificacion: "El proveedor no entregó los bornes a tiempo.",
      ...datos,
    });

  const avisos = async (usuarioId, tipo) => {
    const [filas] = await pool.query(
      "SELECT mensaje, enlace FROM notificaciones WHERE usuario_id = ? AND tipo = ?",
      [usuarioId, tipo]
    );
    return filas;
  };

  const auditados = async (tabla, registroId) => {
    const [[fila]] = await pool.query(
      "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = ? AND registro_id = ?",
      [tabla, registroId]
    );
    return fila.n;
  };

  const actividadDe = async (id) => {
    const [[fila]] = await pool.query(
      `SELECT responsable_id, DATE_FORMAT(fecha_fin, '%Y-%m-%d') AS fecha_fin,
              DATE_FORMAT(suspendida_hasta, '%Y-%m-%d') AS suspendida_hasta,
              suspension_motivo, suspendida_por
         FROM proyecto_actividades WHERE id = ?`,
      [id]
    );
    return fila;
  };

  const filaDelTablero = async (usuarioId, operarioId) => {
    const r = await get("/produccion/tablero", usuarioId);
    expect(r.status).toBe(200);
    return { tablero: r.body, fila: r.body.operarios.find((o) => o.id === operarioId) };
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    await crearUsuario("director", "Director de Operaciones y Producción");
    await crearUsuario("jefeEquipos", "Jefe Produccion de Equipos");
    await crearUsuario("jefeInstalaciones", "Jefe de Produccion e Instalaciones");
    await crearUsuario("jefeSoporte", "Jefe de Soporte Tecnico y mantenimiento");
    await crearUsuario("th", "Coordinador de Talento Humano");
    await crearUsuario("sst", "Jefe Sistema Integrado De Gestion");
    await crearUsuario("jefe", "Jefe de Proyectos");
    await crearUsuario("etapa", "Ingeniero de diseño y producción");
    await crearUsuario("comercial", "Gestor Comercial");
    await crearUsuario("operario", "Operario de Planta");
    await crearUsuario("operario2", "Técnico Mantenimiento y Ensamble");
    const [c] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente SOL', 'NIT', ?, ?)`,
      [`SOL-${sufijo}`, ids.jefe]
    );
    ids.cliente = c.insertId;
    const [p] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto SOL', 'produccion', ?)`,
      [`SOL-${sufijo}`, ids.cliente, ids.jefe]
    );
    ids.proyecto = p.insertId;
    await pool.query(
      "INSERT INTO proyecto_fase_responsables (proyecto_id, fase, usuario_id) VALUES (?, 'produccion', ?)",
      [ids.proyecto, ids.etapa]
    );
    act.aplazar = await crearActividad("Aplazar");
    act.rechazar = await crearActividad("Rechazar");
    act.reasignar = await crearActividad("Reasignar");
    act.suspender = await crearActividad("Suspender");
    act.directa = await crearActividad("Directa");
    act.tiempo = await crearActividad("Tiempo");
    act.ausente = await crearActividad("Ausente", { responsable: ids.operario2 });
    app = crearApp();
  });

  afterAll(async () => {
    const [actividades] = await pool.query(
      "SELECT id FROM proyecto_actividades WHERE proyecto_id = ?",
      [ids.proyecto]
    );
    const actividadIds = actividades.map((a) => a.id);
    const [atrasos] = await pool.query("SELECT id FROM actividad_atrasos WHERE usuario_id IN (?)", [
      ids.usuarios,
    ]);
    const [ausencias] = await pool.query("SELECT id FROM ausencias WHERE usuario_id IN (?)", [
      ids.usuarios,
    ]);
    const [correcciones] = await pool.query(
      "SELECT id FROM periodo_correcciones WHERE usuario_id IN (?)",
      [ids.usuarios]
    );
    const [periodos] = await pool.query(
      "SELECT id FROM actividad_periodos_trabajo WHERE actividad_id IN (?)",
      [actividadIds]
    );
    const lista = (filas) => (filas.length ? filas.map((f) => f.id) : [0]);
    await pool.query("DELETE FROM archivos_adjuntos WHERE subido_por IN (?)", [ids.usuarios]);
    await pool.query("DELETE FROM periodo_correcciones WHERE usuario_id IN (?)", [ids.usuarios]);
    await pool.query("DELETE FROM actividad_atrasos WHERE usuario_id IN (?)", [ids.usuarios]);
    await pool.query("DELETE FROM ausencias WHERE usuario_id IN (?)", [ids.usuarios]);
    await pool.query("DELETE FROM actividad_periodos_trabajo WHERE actividad_id IN (?)", [
      actividadIds,
    ]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id = ?", [
      ids.proyecto,
    ]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query(
      `DELETE FROM auditoria WHERE usuario_id IN (?)
          OR (tabla = 'actividad_atrasos' AND registro_id IN (?))
          OR (tabla = 'ausencias' AND registro_id IN (?))
          OR (tabla = 'periodo_correcciones' AND registro_id IN (?))
          OR (tabla = 'actividad_periodos_trabajo' AND registro_id IN (?))`,
      [ids.usuarios, lista(atrasos), lista(ausencias), lista(correcciones), lista(periodos)]
    );
    // Avisos a supervisores, Talento Humano y SST de otras suites que corren a la vez.
    await pool.query("DELETE FROM notificaciones WHERE mensaje LIKE ?", [`%${sufijo}%`]);
    await borrarUsuariosConAvisos(pool, ids.usuarios);
    await pool.end();
  });

  describe("atrasos", () => {
    test("enviado dos veces con el mismo código queda una vez y avisa a los 4 supervisores y a la etapa", async () => {
      const idCliente = uuid();
      const primero = await atraso(act.aplazar, { id_cliente: idCliente, sin_conexion: true });
      expect(primero.status).toBe(201);
      expect(primero.body.atraso).toMatchObject({ estado: "reportado", causa: "proveedor" });
      const segundo = await atraso(act.aplazar, { id_cliente: idCliente });
      expect(segundo.status).toBe(201);
      expect(segundo.body.atraso.id).toBe(primero.body.atraso.id);
      const [[n]] = await pool.query(
        "SELECT COUNT(*) AS n FROM actividad_atrasos WHERE actividad_id = ?",
        [act.aplazar]
      );
      expect(n.n).toBe(1);
      ids.atrasoAplazar = primero.body.atraso.id;
      for (const clave of [
        "director",
        "jefeEquipos",
        "jefeInstalaciones",
        "jefeSoporte",
        "etapa",
      ]) {
        const lista = await avisos(ids[clave], "atraso_reportado");
        expect(lista).toHaveLength(1);
        expect(lista[0].enlace).toBe(`#/produccion?operario=${ids.operario}&tarea=${act.aplazar}`);
      }
      expect(await avisos(ids.comercial, "atraso_reportado")).toHaveLength(0);
      expect(await auditados("actividad_atrasos", ids.atrasoAplazar)).toBe(1);
    });

    test("pide justificación de 20 caracteres y fecha posterior a la actual; uno pendiente por tarea", async () => {
      const corta = await atraso(act.rechazar, { justificacion: "Sin material" });
      expect(corta.status).toBe(400);
      expect(corta.body.problemas.join(" ")).toMatch(/20 caracteres/);
      const antes = await atraso(act.rechazar, { fecha_fin_propuesta: dentroDe(2) });
      expect(antes.status).toBe(400);
      expect(antes.body.problemas[0]).toMatch(/posterior a la fecha de fin actual/);
      const otro = await atraso(act.aplazar);
      expect(otro.status).toBe(409);
      // Solo el responsable de la tarea reporta su atraso.
      const ajeno = await atraso(act.aplazar, {}, ids.operario2);
      expect(ajeno.status).toBe(404);
    });

    test("el operario no lista ni decide atrasos; otro usuario sin permiso tampoco (403)", async () => {
      expect((await get("/produccion/atrasos", ids.operario)).status).toBe(403);
      const decide = await post(
        `/produccion/atrasos/${ids.atrasoAplazar}/decision`,
        ids.comercial,
        {
          accion: "aplazar",
          fecha_fin: dentroDe(6),
        }
      );
      expect(decide.status).toBe(403);
      const lista = await get("/produccion/atrasos", ids.director);
      expect(lista.status).toBe(200);
      expect(lista.body.atrasos.map((a) => a.id)).toContain(ids.atrasoAplazar);
      // El responsable de la etapa los ve (solo los de sus etapas).
      const etapa = await get("/produccion/atrasos", ids.etapa);
      expect(etapa.body.atrasos.map((a) => a.id)).toContain(ids.atrasoAplazar);
    });

    test("el panel lo muestra por decidir y marca la tarea", async () => {
      const { tablero, fila } = await filaDelTablero(ids.director, ids.operario);
      const alerta = tablero.alertas.find((a) => a.atraso_id === ids.atrasoAplazar);
      expect(alerta).toMatchObject({ tipo: "atraso", actividad_id: act.aplazar });
      expect(fila.tareas.find((t) => t.id === act.aplazar).atraso_pendiente).toBe(
        ids.atrasoAplazar
      );
    });

    test("aplazar mueve la fecha de fin, avisa al operario y no se decide dos veces (409)", async () => {
      const r = await post(`/produccion/atrasos/${ids.atrasoAplazar}/decision`, ids.director, {
        accion: "aplazar",
        fecha_fin: dentroDe(6),
      });
      expect(r.status).toBe(200);
      expect(r.body.atraso).toMatchObject({ estado: "aplazada", decidido_por: ids.director });
      expect((await actividadDe(act.aplazar)).fecha_fin).toBe(dentroDe(6));
      const otra = await post(
        `/produccion/atrasos/${ids.atrasoAplazar}/decision`,
        ids.jefeEquipos,
        {
          accion: "rechazar",
          respuesta: "Tarde",
        }
      );
      expect(otra.status).toBe(409);
      const respuesta = await avisos(ids.operario, "atraso_decidido");
      expect(respuesta).toHaveLength(1);
      expect(respuesta[0].enlace).toBe(`#/produccion/tarea/${act.aplazar}`);
      expect(await auditados("actividad_atrasos", ids.atrasoAplazar)).toBe(2);
      expect(await auditados("proyecto_actividades", act.aplazar)).toBeGreaterThanOrEqual(1);
    });

    test("rechazar pide la respuesta y deja la tarea igual", async () => {
      const reporte = await atraso(act.rechazar);
      expect(reporte.status).toBe(201);
      const sin = await post(`/produccion/atrasos/${reporte.body.atraso.id}/decision`, ids.etapa, {
        accion: "rechazar",
      });
      expect(sin.status).toBe(400);
      const r = await post(`/produccion/atrasos/${reporte.body.atraso.id}/decision`, ids.etapa, {
        accion: "rechazar",
        respuesta: "El material llegó ayer: termínala en la fecha.",
      });
      expect(r.status).toBe(200);
      expect(r.body.atraso.estado).toBe("rechazado");
      expect((await actividadDe(act.rechazar)).fecha_fin).toBe(dentroDe(3));
    });

    test("reasignar cambia el responsable, cierra el tiempo abierto y avisa al nuevo", async () => {
      const inicio = await post(
        `/produccion/mis-tareas/${act.reasignar}/iniciar`,
        ids.operario,
        {}
      );
      expect(inicio.status).toBe(200);
      const reporte = await atraso(act.reasignar);
      const r = await post(`/produccion/atrasos/${reporte.body.atraso.id}/decision`, ids.director, {
        accion: "reasignar",
        responsable_id: ids.operario2,
      });
      expect(r.status).toBe(200);
      expect(r.body.atraso.estado).toBe("reasignada");
      expect((await actividadDe(act.reasignar)).responsable_id).toBe(ids.operario2);
      const [[abierto]] = await pool.query(
        "SELECT COUNT(*) AS n FROM actividad_periodos_trabajo WHERE actividad_id = ? AND fin IS NULL",
        [act.reasignar]
      );
      expect(abierto.n).toBe(0);
      expect(await avisos(ids.operario2, "actividad_asignada")).toHaveLength(1);
      const anterior = (await avisos(ids.operario, "atraso_decidido")).find((a) =>
        a.mensaje.includes("Reasignar")
      );
      expect(anterior.enlace).toBe("#/produccion/mis-tareas");
    });
  });

  describe("tarea suspendida", () => {
    test("suspender pide el regreso después de hoy y el motivo; luego no se trabaja (409)", async () => {
      const reporte = await atraso(act.suspender);
      const ruta = `/produccion/atrasos/${reporte.body.atraso.id}/decision`;
      const hoyMismo = await post(ruta, ids.director, {
        accion: "suspender",
        suspendida_hasta: hoy,
        respuesta: "Sin material",
      });
      expect(hoyMismo.status).toBe(400);
      const r = await post(ruta, ids.director, {
        accion: "suspender",
        suspendida_hasta: dentroDe(4),
        fecha_fin: dentroDe(6),
        respuesta: "Esperamos el material del proveedor",
      });
      expect(r.status).toBe(200);
      expect(await actividadDe(act.suspender)).toMatchObject({
        suspendida_hasta: dentroDe(4),
        suspension_motivo: "Esperamos el material del proveedor",
        suspendida_por: ids.director,
        fecha_fin: dentroDe(6),
      });
      const detalle = await get(`/produccion/mis-tareas/${act.suspender}`, ids.operario);
      expect(detalle.body.tarea.estado_operario).toBe("suspendida");
      expect(detalle.body.tarea.suspension).toEqual({
        hasta: dentroDe(4),
        motivo: "Esperamos el material del proveedor",
      });
      expect(detalle.body.tarea.atrasos[0]).toMatchObject({ estado: "suspendida" });
      const iniciar = await post(`/produccion/mis-tareas/${act.suspender}/iniciar`, ids.operario);
      expect(iniciar.status).toBe(409);
      expect(iniciar.body.error).toMatch(/suspendida hasta el/);
    });

    test("no cuenta como vencida ni en riesgo y el panel la cuenta como suspendida", async () => {
      // Una fecha de fin ya pasada (como si la suspensión se hubiera hecho antes).
      await pool.query("UPDATE proyecto_actividades SET fecha_fin = '2026-01-05' WHERE id = ?", [
        act.suspender,
      ]);
      const lista = await get("/produccion/mis-tareas", ids.operario);
      const suya = lista.body.tareas.find((t) => t.id === act.suspender);
      expect(suya).toMatchObject({ estado_operario: "suspendida", vencida: false });
      const { tablero, fila } = await filaDelTablero(ids.director, ids.operario);
      const tarea = fila.tareas.find((t) => t.id === act.suspender);
      expect(tarea).toMatchObject({ vencida: false, en_riesgo: false, suspendida: true });
      expect(fila.suspendidas).toBeGreaterThanOrEqual(1);
      expect(
        tablero.alertas.filter((a) => a.actividad_id === act.suspender && a.tipo !== "atraso")
      ).toEqual([]);
      await pool.query("UPDATE proyecto_actividades SET fecha_fin = ? WHERE id = ?", [
        dentroDe(6),
        act.suspender,
      ]);
    });

    test("el día en que se retoma avisa una vez al operario y a quien la suspendió", async () => {
      await pool.query("UPDATE proyecto_actividades SET suspendida_hasta = ? WHERE id = ?", [
        hoy,
        act.suspender,
      ]);
      await generarAvisosReanudacion(pool);
      await generarAvisosReanudacion(pool);
      const operario = (await avisos(ids.operario, "tarea_reanudada")).filter(
        (a) => a.enlace === `#/produccion/tarea/${act.suspender}`
      );
      expect(operario).toHaveLength(1);
      expect(await avisos(ids.director, "tarea_reanudada")).toHaveLength(1);
      const iniciar = await post(`/produccion/mis-tareas/${act.suspender}/iniciar`, ids.operario);
      expect(iniciar.status).toBe(200);
      await post(`/produccion/mis-tareas/${act.suspender}/pausar`, ids.operario);
    });

    test("sin atraso: el responsable de la etapa suspende y reanuda; otro, no (403)", async () => {
      const ruta = `/produccion/actividades/${act.directa}/decision`;
      const comercial = await post(ruta, ids.comercial, {
        accion: "suspender",
        suspendida_hasta: dentroDe(2),
        respuesta: "Sin material",
      });
      expect(comercial.status).toBe(403);
      const rechazar = await post(ruta, ids.etapa, { accion: "rechazar", respuesta: "No" });
      expect(rechazar.status).toBe(400);
      const noSuspendida = await post(ruta, ids.etapa, { accion: "reanudar" });
      expect(noSuspendida.status).toBe(409);
      const suspender = await post(ruta, ids.etapa, {
        accion: "suspender",
        suspendida_hasta: dentroDe(2),
        respuesta: "Falta el plano revisado",
      });
      expect(suspender.status).toBe(200);
      const aviso = await avisos(ids.operario, "tarea_suspendida");
      expect(aviso.some((a) => a.mensaje.includes("Falta el plano revisado"))).toBe(true);
      const reanudar = await post(ruta, ids.director, { accion: "reanudar" });
      expect(reanudar.status).toBe(200);
      expect((await actividadDe(act.directa)).suspendida_hasta).toBeNull();
      expect(await avisos(ids.operario, "tarea_reanudada")).toHaveLength(2);
    });
  });

  describe("ausencias", () => {
    const manana = () => dentroDe(1);
    const solicitud = (datos = {}) =>
      post("/produccion/mis-ausencias", ids.operario, {
        tipo: "cita_medica",
        desde: `${manana()}T07:30:00-05:00`,
        hasta: `${manana()}T17:30:00-05:00`,
        justificacion: "Cita con el especialista",
        ...datos,
      });

    test("el operario la pide una sola vez aunque llegue dos veces; avisa también a Talento Humano y SST", async () => {
      const idCliente = uuid();
      const r = await solicitud({ id_cliente: idCliente });
      expect(r.status).toBe(201);
      expect(r.body.ausencia).toMatchObject({ estado: "solicitada", origen: "solicitud" });
      const otra = await solicitud({ id_cliente: idCliente });
      expect(otra.body.ausencia.id).toBe(r.body.ausencia.id);
      ids.ausencia = r.body.ausencia.id;
      for (const clave of ["director", "jefeSoporte", "th", "sst", "etapa"]) {
        expect(await avisos(ids[clave], "ausencia_solicitada")).toHaveLength(1);
      }
      expect(await avisos(ids.comercial, "ausencia_solicitada")).toHaveLength(0);
      const mal = await solicitud({ hasta: `${manana()}T07:00:00-05:00` });
      expect(mal.status).toBe(400);
      expect((await get("/produccion/mis-ausencias", ids.operario)).body.ausencias).toHaveLength(1);
    });

    test("la lista es de supervisores, Talento Humano y SST; el panel muestra la solicitud solo a ellos", async () => {
      expect((await get("/produccion/ausencias", ids.comercial)).status).toBe(403);
      expect((await get("/produccion/ausencias", ids.etapa)).status).toBe(403);
      expect((await get("/produccion/ausencias", ids.operario)).status).toBe(403);
      const th = await get("/produccion/ausencias?estado=solicitada", ids.th);
      expect(th.status).toBe(200);
      expect(th.body.ausencias.map((a) => a.id)).toContain(ids.ausencia);
      expect(th.body.operarios.map((o) => o.id)).toContain(ids.operario);
      const director = await get("/produccion/tablero", ids.director);
      expect(director.body.alertas.some((a) => a.ausencia_id === ids.ausencia)).toBe(true);
      const etapa = await get("/produccion/tablero", ids.etapa);
      expect(etapa.body.alertas.some((a) => a.tipo === "ausencia")).toBe(false);
    });

    test("el soporte lo ven solo el operario, Talento Humano y SST", async () => {
      const subir = await request(app)
        .post(`/produccion/mis-ausencias/${ids.ausencia}/soporte`)
        .set(como(ids.operario))
        .field("id_cliente", uuid())
        .attach("archivo", Buffer.from("pdf"), {
          filename: "cita.pdf",
          contentType: "application/pdf",
        });
      expect(subir.status).toBe(201);
      const archivoId = subir.body.archivo.id;
      const th = await get(`/produccion/ausencias/${ids.ausencia}/soportes`, ids.th);
      expect(th.status).toBe(200);
      expect(th.body.archivos).toHaveLength(1);
      const sst = await get(`/produccion/ausencias/${ids.ausencia}/soporte/${archivoId}`, ids.sst);
      expect(sst.status).toBe(200);
      expect(sst.headers["cache-control"]).toMatch(/no-store/);
      const director = await get(`/produccion/ausencias/${ids.ausencia}/soportes`, ids.director);
      expect(director.status).toBe(403);
      const lista = await get("/produccion/ausencias", ids.director);
      expect(lista.body.ausencias.find((a) => a.id === ids.ausencia)).toMatchObject({
        soportes: 1,
        puede_ver_soporte: false,
      });
      // Por las rutas generales de archivos no se llega.
      const general = await get(
        `/archivos-adjuntos?tabla=ausencias&registro_id=${ids.ausencia}`,
        ids.director
      );
      expect(general.status).toBe(400);
    });

    test("Talento Humano la aprueba una vez (409 la segunda) y le avisa al operario", async () => {
      const r = await post(`/produccion/ausencias/${ids.ausencia}/decision`, ids.th, {
        aprobar: true,
      });
      expect(r.status).toBe(200);
      expect(r.body.ausencia).toMatchObject({ estado: "aprobada", decidido_por: ids.th });
      const otra = await post(`/produccion/ausencias/${ids.ausencia}/decision`, ids.director, {
        aprobar: false,
        respuesta: "No",
      });
      expect(otra.status).toBe(409);
      expect(await avisos(ids.operario, "ausencia_decidida")).toHaveLength(1);
      // Ya decidida, el operario no la anula; quien gestiona ausencias, sí.
      const operario = await post(
        `/produccion/mis-ausencias/${ids.ausencia}/anulacion`,
        ids.operario
      );
      expect(operario.status).toBe(409);
      expect(await auditados("ausencias", ids.ausencia)).toBe(2);
    });

    test("registrada por SST queda aprobada y descuenta la capacidad del operario", async () => {
      const ahora = Date.now();
      const noOperario = await post("/produccion/ausencias", ids.sst, {
        usuario_id: ids.comercial,
        tipo: "vacaciones",
        desde: new Date(ahora - HORA_MS).toISOString(),
        hasta: new Date(ahora + 5 * 24 * HORA_MS).toISOString(),
        justificacion: "Vacaciones colectivas",
      });
      expect(noOperario.status).toBe(400);
      const r = await post("/produccion/ausencias", ids.sst, {
        usuario_id: ids.operario2,
        tipo: "incapacidad",
        desde: new Date(ahora - HORA_MS).toISOString(),
        hasta: new Date(ahora + 5 * 24 * HORA_MS).toISOString(),
        justificacion: "Incapacidad de cinco días",
      });
      expect(r.status).toBe(201);
      expect(r.body.ausencia).toMatchObject({ estado: "aprobada", origen: "registro" });
      ids.ausenciaRegistrada = r.body.ausencia.id;
      expect(await avisos(ids.operario2, "ausencia_registrada")).toHaveLength(1);

      const { tablero, fila } = await filaDelTablero(ids.director, ids.operario2);
      const otro = tablero.operarios.find((o) => o.id === ids.operario);
      expect(fila.disponibilidad.clave).toBe("ausente");
      expect(fila.disponibilidad.ausencia.tipo).toBe("incapacidad");
      expect(fila.carga_7_dias.capacidad).toBeLessThan(otro.carga_7_dias.capacidad);
      expect(
        tablero.alertas.some(
          (a) => a.tipo === "afectada_ausencia" && a.actividad_id === act.ausente
        )
      ).toBe(true);
      const asignables = await get("/produccion/asignables", ids.director);
      expect(
        asignables.body.operarios.find((o) => o.id === ids.operario2).disponibilidad.clave
      ).toBe("ausente");
    });

    test("anular: el operario la suya mientras esté por decidir; Talento Humano, una aprobada", async () => {
      const r = await solicitud({ tipo: "permiso", justificacion: "Diligencia personal" });
      expect(r.status).toBe(201);
      const propia = await post(
        `/produccion/mis-ausencias/${r.body.ausencia.id}/anulacion`,
        ids.operario
      );
      expect(propia.status).toBe(200);
      expect(propia.body.ausencia.estado).toBe("anulada");
      const th = await post(`/produccion/ausencias/${ids.ausenciaRegistrada}/anulacion`, ids.th, {
        respuesta: "Se reintegró antes",
      });
      expect(th.status).toBe(200);
      expect(th.body.ausencia.estado).toBe("anulada");
      expect(await avisos(ids.operario2, "ausencia_anulada")).toHaveLength(1);
    });

    test("horas fuera de la jornada del mes, solo para quien gestiona ausencias", async () => {
      expect((await get("/produccion/fuera-de-jornada", ids.comercial)).status).toBe(403);
      const r = await get(`/produccion/fuera-de-jornada?mes=${hoy.slice(0, 7)}`, ids.th);
      expect(r.status).toBe(200);
      expect(r.body.mes).toBe(hoy.slice(0, 7));
      const fila = r.body.operarios.find((o) => o.id === ids.operario);
      expect(fila).toEqual(
        expect.objectContaining({
          minutos_dentro: expect.any(Number),
          minutos_fuera: expect.any(Number),
        })
      );
      expect(JSON.stringify(r.body)).not.toMatch(/@speal\.test/);
    });
  });

  describe("correcciones de tiempo", () => {
    const ahora = Date.now();
    const instante = (horasAtras) => new Date(ahora - horasAtras * HORA_MS);

    beforeAll(async () => {
      const crear = async (inicio, fin) => {
        const [r] = await pool.query(
          `INSERT INTO actividad_periodos_trabajo (actividad_id, usuario_id, inicio, fin)
           VALUES (?, ?, ?, ?)`,
          [act.tiempo, ids.operario, inicio, fin]
        );
        return r.insertId;
      };
      ids.periodo1 = await crear(instante(30), instante(29));
      ids.periodo2 = await crear(instante(28), instante(27));
    });

    const pedir = (periodoId, datos = {}, usuarioId = ids.operario) =>
      post(`/produccion/mis-tareas/${act.tiempo}/periodos/${periodoId}/correccion`, usuarioId, {
        inicio: instante(30).toISOString(),
        fin: instante(28.5).toISOString(),
        justificacion: "Olvidé pausar al salir a almorzar",
        ...datos,
      });

    test("el operario la pide una vez por periodo; el fin no puede quedar en el futuro", async () => {
      const futuro = await pedir(ids.periodo1, {
        fin: new Date(ahora + 2 * HORA_MS).toISOString(),
      });
      expect(futuro.status).toBe(400);
      const idCliente = uuid();
      const r = await pedir(ids.periodo1, { id_cliente: idCliente });
      expect(r.status).toBe(201);
      expect(r.body.correccion.estado).toBe("solicitada");
      const repetida = await pedir(ids.periodo1, { id_cliente: idCliente });
      expect(repetida.body.correccion.id).toBe(r.body.correccion.id);
      const otra = await pedir(ids.periodo1);
      expect(otra.status).toBe(409);
      const ajeno = await pedir(ids.periodo1, {}, ids.operario2);
      expect(ajeno.status).toBe(404);
      ids.correccion1 = r.body.correccion.id;
      expect(await avisos(ids.director, "correccion_tiempo")).toHaveLength(1);
      const detalle = await get(`/produccion/mis-tareas/${act.tiempo}`, ids.operario);
      const periodo = detalle.body.tarea.periodos.find((p) => p.id === ids.periodo1);
      expect(periodo.correccion.estado).toBe("solicitada");
    });

    test("aprobada, actualiza el periodo con auditoría; no se decide dos veces", async () => {
      const comercial = await post(
        `/produccion/correcciones/${ids.correccion1}/decision`,
        ids.comercial,
        {
          aprobar: true,
        }
      );
      expect(comercial.status).toBe(403);
      const sinRespuesta = await post(
        `/produccion/correcciones/${ids.correccion1}/decision`,
        ids.director,
        { aprobar: false }
      );
      expect(sinRespuesta.status).toBe(400);
      const r = await post(`/produccion/correcciones/${ids.correccion1}/decision`, ids.director, {
        aprobar: true,
      });
      expect(r.status).toBe(200);
      expect(r.body.correccion.estado).toBe("aprobada");
      const [[periodo]] = await pool.query(
        "SELECT inicio, fin FROM actividad_periodos_trabajo WHERE id = ?",
        [ids.periodo1]
      );
      expect(new Date(periodo.fin).getTime()).toBe(
        Math.floor(instante(28.5).getTime() / 1000) * 1000
      );
      expect(await auditados("actividad_periodos_trabajo", ids.periodo1)).toBe(1);
      expect(await auditados("periodo_correcciones", ids.correccion1)).toBe(2);
      const otra = await post(
        `/produccion/correcciones/${ids.correccion1}/decision`,
        ids.director,
        {
          aprobar: true,
        }
      );
      expect(otra.status).toBe(409);
      expect(await avisos(ids.operario, "correccion_decidida")).toHaveLength(1);
    });

    test("una corrección que se cruza con otro periodo no se aprueba (400)", async () => {
      const r = await pedir(ids.periodo2, {
        inicio: instante(29).toISOString(),
        fin: instante(27).toISOString(),
      });
      expect(r.status).toBe(201);
      const aprobar = await post(
        `/produccion/correcciones/${r.body.correccion.id}/decision`,
        ids.etapa,
        {
          aprobar: true,
        }
      );
      expect(aprobar.status).toBe(400);
      expect(aprobar.body.problemas[0]).toMatch(/se cruza con otro periodo/);
      const rechazar = await post(
        `/produccion/correcciones/${r.body.correccion.id}/decision`,
        ids.etapa,
        {
          aprobar: false,
          respuesta: "Se cruza con tu otro periodo",
        }
      );
      expect(rechazar.status).toBe(200);
      expect(rechazar.body.correccion.estado).toBe("rechazada");
    });
  });

  test("Mi semana trae las solicitudes del operario", async () => {
    const r = await get("/produccion/mi-semana", ids.operario);
    expect(r.status).toBe(200);
    const { solicitudes } = r.body.semana;
    expect(solicitudes.atrasos.length).toBeGreaterThanOrEqual(4);
    expect(solicitudes.ausencias.map((a) => a.estado)).toEqual(
      expect.arrayContaining(["aprobada", "anulada"])
    );
    expect(solicitudes.correcciones.map((c) => c.estado)).toEqual(
      expect.arrayContaining(["aprobada", "rechazada"])
    );
    expect(solicitudes.ausencias.find((a) => a.estado === "aprobada").soportes).toBe(1);
  });
});
