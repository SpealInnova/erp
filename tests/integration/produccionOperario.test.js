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
  descargarArchivo: jest.fn().mockResolvedValue(Buffer.from("contenido-de-prueba")),
}));

const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const correo = require("../../src/servicios/correo");
const archivosDrive = require("../../src/servicios/archivosDrive");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 8a: el operario recibe sus tareas, inicia y pausa, sube fotos, reporta novedades y
// finaliza; lo enviado dos veces (sin conexión) cuenta una. Asignar a un operario lo hacen el
// Director de Operaciones y el responsable de la etapa.
describirSiHayBD("Tareas de producción de los operarios (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const ids = { proyectos: [], usuarios: [] };
  const act = {};

  const como = (usuarioId) => ({
    Authorization: `Bearer ${jwt.sign({ id: usuarioId, rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const uuid = () => crypto.randomUUID();

  async function crearUsuario(clave, cargo) {
    const [r] = await pool.query(
      `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
       VALUES (?, ?, 'x', 'tester', ?, 1)`,
      [`Prod ${clave}`, `prod-${clave}-${sufijo}@speal.test`, cargo]
    );
    ids[clave] = r.insertId;
    ids.usuarios.push(r.insertId);
  }

  async function crearProyecto(etiqueta, estado) {
    const [r] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, ?, ?, ?)`,
      [`PO-${etiqueta}-${sufijo}`, ids.cliente, `Proyecto ${etiqueta}`, estado, ids.jefe]
    );
    ids.proyectos.push(r.insertId);
    return r.insertId;
  }

  async function crearActividad(proyectoId, fase, descripcion, extra = {}) {
    const [r] = await pool.query(
      `INSERT INTO proyecto_actividades
         (proyecto_id, fase, categoria, descripcion, orden, origen, estado, es_critica,
          fecha_fin, responsable_id)
       VALUES (?, ?, 'Producción', ?, 1, 'manual', 'pendiente', ?, ?, ?)`,
      [
        proyectoId,
        fase,
        descripcion,
        extra.critica ? 1 : 0,
        extra.fechaFin || null,
        extra.responsable || null,
      ]
    );
    return r.insertId;
  }

  const asignar = (proyectoId, actividadId, usuarioId, datos) =>
    request(app)
      .put(`/proyectos/${proyectoId}/actividades/${actividadId}`)
      .set(como(usuarioId))
      .send(datos);

  const tarea = (actividadId, usuarioId = ids.operario) =>
    request(app).get(`/produccion/mis-tareas/${actividadId}`).set(como(usuarioId));

  const accion = (actividadId, que, datos = {}, usuarioId = ids.operario) =>
    request(app)
      .post(`/produccion/mis-tareas/${actividadId}/${que}`)
      .set(como(usuarioId))
      .send(datos);

  const subirFoto = (actividadId, idCliente, campos = {}) => {
    let req = request(app)
      .post(`/produccion/mis-tareas/${actividadId}/fotos`)
      .set(como(ids.operario))
      .attach("archivo", Buffer.from("jpeg"), { filename: "foto.jpg", contentType: "image/jpeg" });
    if (idCliente) req = req.field("id_cliente", idCliente);
    for (const [campo, valor] of Object.entries(campos)) req = req.field(campo, String(valor));
    return req;
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    await crearUsuario("director", "Director de Operaciones y Producción");
    await crearUsuario("calidad", "Jefe Sistema Integrado De Gestion");
    await crearUsuario("jefe", "Jefe de Proyectos");
    // Responsable de la etapa de producción, sin cargo de supervisor (8a-2).
    await crearUsuario("etapa", "Ingeniero de diseño y producción");
    // Los otros tres supervisores de producción (8a-2) y un responsable de otra etapa.
    await crearUsuario("jefeEquipos", "Jefe Produccion de Equipos");
    await crearUsuario("jefeInstalaciones", "Jefe de Produccion e Instalaciones");
    await crearUsuario("jefeSoporte", "Jefe de Soporte Tecnico y mantenimiento");
    await crearUsuario("etapaOtro", "Jefe de Proyectos");
    await crearUsuario("comercial", "Gestor Comercial");
    await crearUsuario("operario", "Operario de Planta");
    await crearUsuario("operario2", "Técnico Mantenimiento y Ensamble");
    const [c] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente PO', 'NIT', ?, ?)`,
      [`PO-${sufijo}`, ids.jefe]
    );
    ids.cliente = c.insertId;
    ids.proyecto = await crearProyecto("PROD", "produccion");
    ids.otroProyecto = await crearProyecto("OTRO", "produccion");
    await pool.query(
      "INSERT INTO proyecto_fase_responsables (proyecto_id, fase, usuario_id) VALUES (?, 'produccion', ?)",
      [ids.proyecto, ids.etapa]
    );
    await pool.query(
      "INSERT INTO proyecto_fase_responsables (proyecto_id, fase, usuario_id) VALUES (?, 'produccion', ?)",
      [ids.otroProyecto, ids.etapaOtro]
    );
    const [eq] = await pool.query(
      `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, descripcion, origen)
       VALUES (?, ?, ?, 'Equipo de prueba', 'historico')`,
      [`PO-SER-${sufijo}`, ids.cliente, ids.proyecto]
    );
    ids.equipo = eq.insertId;
    const [eq2] = await pool.query(
      `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, descripcion, origen)
       VALUES (?, ?, ?, 'Equipo de otro proyecto', 'historico')`,
      [`PO-SER2-${sufijo}`, ids.cliente, ids.otroProyecto]
    );
    ids.equipoOtro = eq2.insertId;

    act.ensamble = await crearActividad(ids.proyecto, "produccion", `Ensamblar tablero ${sufijo}`);
    act.sinFoto = await crearActividad(ids.proyecto, "produccion", `Cablear ${sufijo}`);
    act.vencida = await crearActividad(ids.proyecto, "produccion", `Probar ${sufijo}`, {
      fechaFin: "2026-01-05",
    });
    act.critica = await crearActividad(ids.proyecto, "produccion", `Crítica ${sufijo}`, {
      critica: true,
    });
    act.calidad = await crearActividad(ids.proyecto, "calidad_fat", `FAT ${sufijo}`);
    act.ajena = await crearActividad(ids.otroProyecto, "produccion", `Ajena ${sufijo}`, {
      responsable: ids.operario2,
    });
    act.libre = await crearActividad(ids.proyecto, "produccion", `Sin asignar ${sufijo}`);
    app = crearApp();
  });

  afterAll(async () => {
    const proyectos = ids.proyectos;
    const [actividades] = await pool.query(
      "SELECT id FROM proyecto_actividades WHERE proyecto_id IN (?)",
      [proyectos]
    );
    const actividadIds = actividades.map((a) => a.id);
    const [novedades] = await pool.query(
      "SELECT id FROM actividad_novedades WHERE actividad_id IN (?)",
      [actividadIds]
    );
    const novedadIds = novedades.map((n) => n.id);
    await pool.query("DELETE FROM archivos_adjuntos WHERE subido_por IN (?)", [ids.usuarios]);
    await pool.query("DELETE FROM actividad_novedades WHERE actividad_id IN (?)", [actividadIds]);
    await pool.query("DELETE FROM actividad_periodos_trabajo WHERE actividad_id IN (?)", [
      actividadIds,
    ]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id IN (?)", [
      proyectos,
    ]);
    await pool.query("DELETE FROM equipos WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyecto_drive_carpetas WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    // Avisos de las novedades a Directores y Calidad de otras suites que corren a la vez.
    await pool.query(
      "DELETE FROM notificaciones WHERE tipo = 'novedad_produccion' AND mensaje LIKE ?",
      [`%PO-PROD-${sufijo}%`]
    );
    await pool.query(
      `DELETE FROM auditoria WHERE usuario_id IN (?)
          OR (tabla = 'actividad_novedades' AND registro_id IN (?))`,
      [ids.usuarios, novedadIds.length ? novedadIds : [0]]
    );
    await borrarUsuariosConAvisos(pool, ids.usuarios);
    await pool.end();
  });

  describe("asignación", () => {
    test("otra persona no asigna a un operario (403); el responsable de la etapa sí y le avisa por correo", async () => {
      const comercial = await asignar(ids.proyecto, act.ensamble, ids.comercial, {
        responsable_id: ids.operario,
      });
      expect(comercial.status).toBe(403);
      expect(comercial.body.error).toMatch(
        /supervisores de producción .*o el responsable de esta etapa/
      );

      // Calidad no es responsable de esta etapa ni tiene el permiso de asignar.
      const calidad = await asignar(ids.proyecto, act.ensamble, ids.calidad, {
        responsable_id: ids.operario,
      });
      expect(calidad.status).toBe(403);

      correo.enviarCorreo.mockClear();
      const etapa = await asignar(ids.proyecto, act.ensamble, ids.etapa, {
        responsable_id: ids.operario,
        instrucciones: "  Torque 12 N·m en los bornes.  ",
        tiempo_estimado_min: 90,
        equipo_id: ids.equipo,
        fecha_inicio: "2026-12-01",
        fecha_fin: "2099-12-31",
      });
      expect(etapa.status).toBe(200);
      expect(etapa.body.actividad).toMatchObject({
        responsable_id: ids.operario,
        instrucciones: "Torque 12 N·m en los bornes.",
        tiempo_estimado_min: 90,
        equipo_id: ids.equipo,
      });
      const [[aviso]] = await pool.query(
        "SELECT enlace, mensaje FROM notificaciones WHERE usuario_id = ? AND tipo = 'actividad_asignada'",
        [ids.operario]
      );
      expect(aviso.enlace).toBe(`#/produccion/tarea/${act.ensamble}`);
      expect(correo.enviarCorreo).toHaveBeenCalledTimes(1);
      expect(correo.enviarCorreo.mock.calls[0][0].destinatario).toBe(
        `prod-operario-${sufijo}@speal.test`
      );
    });

    test("el Director de Operaciones asigna en cualquier etapa; a quien no es operario, cualquiera", async () => {
      const director = await asignar(ids.proyecto, act.calidad, ids.director, {
        responsable_id: ids.operario,
      });
      expect(director.status).toBe(200);
      for (const id of [act.sinFoto, act.critica]) {
        const r = await asignar(ids.proyecto, id, ids.director, { responsable_id: ids.operario });
        expect(r.status).toBe(200);
      }
      // 8a-2: nunca se asigna a un operario con fecha de fin anterior a hoy (409).
      const pasada = await asignar(ids.proyecto, act.vencida, ids.director, {
        responsable_id: ids.operario,
      });
      expect(pasada.status).toBe(409);
      expect(pasada.body.error).toMatch(/fecha de fin desde hoy/);
      // La tarea que se venció después de asignada (para las pruebas de la vencida).
      await pool.query("UPDATE proyecto_actividades SET responsable_id = ? WHERE id = ?", [
        ids.operario,
        act.vencida,
      ]);
      const noOperario = await asignar(ids.proyecto, act.libre, ids.comercial, {
        responsable_id: ids.jefe,
      });
      expect(noOperario.status).toBe(200);
      const quitar = await asignar(ids.proyecto, act.libre, ids.comercial, {
        responsable_id: null,
      });
      expect(quitar.status).toBe(200);
    });

    test("el equipo tiene que ser del mismo proyecto (400)", async () => {
      const r = await asignar(ids.proyecto, act.sinFoto, ids.director, {
        equipo_id: ids.equipoOtro,
      });
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/no es de este proyecto/);
    });

    test("cambiar las fechas avisa al operario", async () => {
      const r = await asignar(ids.proyecto, act.sinFoto, ids.director, {
        fecha_fin: "2099-06-30",
      });
      expect(r.status).toBe(200);
      const [[n]] = await pool.query(
        "SELECT COUNT(*) AS n FROM notificaciones WHERE usuario_id = ? AND tipo = 'actividad_fechas'",
        [ids.operario]
      );
      expect(n.n).toBe(1);
    });
  });

  describe("mis tareas", () => {
    test("el operario ve solo sus tareas, sin datos del cliente", async () => {
      const r = await request(app).get("/produccion/mis-tareas").set(como(ids.operario));
      expect(r.status).toBe(200);
      const idsTareas = r.body.tareas.map((t) => t.id);
      expect(idsTareas).toEqual(
        expect.arrayContaining([act.ensamble, act.sinFoto, act.vencida, act.critica, act.calidad])
      );
      expect(idsTareas).not.toContain(act.ajena);
      const ensamble = r.body.tareas.find((t) => t.id === act.ensamble);
      expect(ensamble).toMatchObject({
        codigo_pry: `PO-PROD-${sufijo}`,
        equipo_serial: `PO-SER-${sufijo}`,
        tiempo_estimado_min: 90,
        estado_operario: "pendiente",
        minutos_trabajados: 0,
      });
      expect(JSON.stringify(r.body)).not.toMatch(/Cliente PO|presupuesto|valor/i);

      const ajena = await tarea(act.ajena);
      expect(ajena.status).toBe(404);
      const detalle = await tarea(act.ensamble);
      expect(detalle.status).toBe(200);
      expect(detalle.body.tarea.instrucciones).toBe("Torque 12 N·m en los bornes.");
    });

    test("iniciar dos veces con el mismo código abre un solo periodo y deja la tarea en curso", async () => {
      const idCliente = uuid();
      const primero = await accion(act.ensamble, "iniciar", { id_cliente: idCliente });
      expect(primero.status).toBe(200);
      expect(primero.body.tarea.estado_operario).toBe("en_curso");
      const segundo = await accion(act.ensamble, "iniciar", {
        id_cliente: idCliente,
        sin_conexion: true,
      });
      expect(segundo.status).toBe(200);
      // Otro "Iniciar" con la tarea corriendo tampoco abre otro.
      const tercero = await accion(act.ensamble, "iniciar", { id_cliente: uuid() });
      expect(tercero.status).toBe(200);
      const [periodos] = await pool.query(
        "SELECT * FROM actividad_periodos_trabajo WHERE actividad_id = ?",
        [act.ensamble]
      );
      expect(periodos).toHaveLength(1);
      const [[actividad]] = await pool.query(
        "SELECT estado, iniciada_en FROM proyecto_actividades WHERE id = ?",
        [act.ensamble]
      );
      expect(actividad.estado).toBe("en_curso");
      expect(actividad.iniciada_en).not.toBeNull();
      const [[aud]] = await pool.query(
        "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = 'actividad_periodos_trabajo' AND registro_id = ? AND accion = 'crear'",
        [periodos[0].id]
      );
      expect(aud.n).toBe(1);
    });

    test("pausar con la hora del celular adelantada la deja en ahora; repetirla no cambia nada", async () => {
      const idCliente = uuid();
      const futuro = new Date(Date.now() + 3 * 3600000).toISOString();
      const r = await accion(act.ensamble, "pausar", {
        id_cliente: idCliente,
        registrado_en: futuro,
      });
      expect(r.status).toBe(200);
      expect(r.body.tarea.estado_operario).toBe("en_pausa");
      const [[periodo]] = await pool.query(
        "SELECT fin, id_cliente_fin FROM actividad_periodos_trabajo WHERE actividad_id = ?",
        [act.ensamble]
      );
      expect(periodo.id_cliente_fin).toBe(idCliente);
      expect(new Date(periodo.fin).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
      const otra = await accion(act.ensamble, "pausar", { id_cliente: idCliente });
      expect(otra.status).toBe(200);
      expect(otra.body.tarea.estado_operario).toBe("en_pausa");
    });

    test("la misma foto enviada dos veces queda una sola vez", async () => {
      archivosDrive.subirArchivo.mockClear();
      const idCliente = uuid();
      const uno = await subirFoto(act.ensamble, idCliente);
      expect(uno.status).toBe(201);
      const dos = await subirFoto(act.ensamble, idCliente);
      expect(dos.status).toBe(201);
      expect(dos.body.archivo.id).toBe(uno.body.archivo.id);
      expect(archivosDrive.subirArchivo).toHaveBeenCalledTimes(1);
      const [[n]] = await pool.query(
        "SELECT COUNT(*) AS n FROM archivos_adjuntos WHERE tabla = 'proyecto_actividades' AND registro_id = ? AND deleted_at IS NULL",
        [act.ensamble]
      );
      expect(n.n).toBe(1);

      const descarga = await request(app)
        .get(`/produccion/mis-tareas/${act.ensamble}/archivos/${uno.body.archivo.id}`)
        .set(como(ids.operario));
      expect(descarga.status).toBe(200);
      expect(descarga.headers["content-type"]).toMatch(/image\/jpeg/);
      // Un archivo de la tarea no se baja desde otra tarea.
      const cruzada = await request(app)
        .get(`/produccion/mis-tareas/${act.sinFoto}/archivos/${uno.body.archivo.id}`)
        .set(como(ids.operario));
      expect(cruzada.status).toBe(404);
    });

    test("finalizar sin foto o evidencia da 409", async () => {
      const r = await accion(act.sinFoto, "finalizar", { id_cliente: uuid() });
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/al menos una foto/);
    });

    test("una novedad que detiene la tarea cierra el periodo y avisa a Producción, a la etapa y a Calidad", async () => {
      await accion(act.ensamble, "iniciar", { id_cliente: uuid() });
      correo.enviarCorreo.mockClear();
      const idCliente = uuid();
      const datos = {
        id_cliente: idCliente,
        tipo: "material_no_conforme",
        descripcion: "La lámina llegó doblada.",
        detiene: true,
      };
      const r = await accion(act.ensamble, "novedades", datos);
      expect(r.status).toBe(201);
      expect(r.body.tarea.estado_operario).toBe("en_pausa");
      const repetida = await accion(act.ensamble, "novedades", datos);
      expect(repetida.status).toBe(201);
      expect(repetida.body.novedad.id).toBe(r.body.novedad.id);
      const [novedades] = await pool.query(
        "SELECT id FROM actividad_novedades WHERE actividad_id = ?",
        [act.ensamble]
      );
      expect(novedades).toHaveLength(1);
      ids.novedad = novedades[0].id;

      const [avisos] = await pool.query(
        "SELECT usuario_id FROM notificaciones WHERE tipo = 'novedad_produccion' AND usuario_id IN (?)",
        [[ids.director, ids.etapa, ids.calidad, ids.comercial, ids.operario]]
      );
      expect(avisos.map((a) => a.usuario_id).sort()).toEqual(
        [ids.director, ids.etapa, ids.calidad].sort()
      );
      // 8a-2: también a los otros tres supervisores de producción.
      const [aJefes] = await pool.query(
        "SELECT DISTINCT usuario_id FROM notificaciones WHERE tipo = 'novedad_produccion' AND usuario_id IN (?)",
        [[ids.jefeEquipos, ids.jefeInstalaciones, ids.jefeSoporte, ids.etapaOtro]]
      );
      expect(aJefes.map((a) => a.usuario_id).sort()).toEqual(
        [ids.jefeEquipos, ids.jefeInstalaciones, ids.jefeSoporte].sort()
      );

      const foto = await subirFoto(act.ensamble, uuid(), { novedad_id: ids.novedad });
      expect(foto.status).toBe(201);
      const detalle = await tarea(act.ensamble);
      expect(detalle.body.tarea.novedades[0].fotos).toHaveLength(1);
    });

    test("Producción responde la novedad una vez y avisa al operario", async () => {
      const comercial = await request(app)
        .post(`/produccion/novedades/${ids.novedad}/respuesta`)
        .set(como(ids.comercial))
        .send({ respuesta: "Ya va" });
      expect(comercial.status).toBe(403);
      const r = await request(app)
        .post(`/produccion/novedades/${ids.novedad}/respuesta`)
        .set(como(ids.director))
        .send({ respuesta: "Se repone la lámina mañana." });
      expect(r.status).toBe(200);
      expect(r.body.novedad.atendida_por).toBe(ids.director);
      const otra = await request(app)
        .post(`/produccion/novedades/${ids.novedad}/respuesta`)
        .set(como(ids.etapa))
        .send({ respuesta: "Otra" });
      expect(otra.status).toBe(409);
      const [[aviso]] = await pool.query(
        "SELECT enlace FROM notificaciones WHERE usuario_id = ? AND tipo = 'novedad_atendida'",
        [ids.operario]
      );
      expect(aviso.enlace).toBe(`#/produccion/tarea/${act.ensamble}`);
      const [[aud]] = await pool.query(
        "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = 'actividad_novedades' AND registro_id = ?",
        [ids.novedad]
      );
      expect(aud.n).toBe(2);

      const lista = await request(app)
        .get("/produccion/novedades?estado=atendidas")
        .set(como(ids.director));
      expect(lista.status).toBe(200);
      expect(lista.body.novedades.map((n) => n.id)).toContain(ids.novedad);
    });

    test("finalizar una vencida pide la causa del retraso; con ella queda finalizada y cierra el periodo", async () => {
      await accion(act.vencida, "iniciar", { id_cliente: uuid() });
      await subirFoto(act.vencida, uuid());
      const sin = await accion(act.vencida, "finalizar", {});
      expect(sin.status).toBe(409);
      expect(sin.body.requiere).toBe("causa_retraso");
      const con = await accion(act.vencida, "finalizar", {
        id_cliente: uuid(),
        causa_retraso: "proveedor",
      });
      expect(con.status).toBe(200);
      expect(con.body.tarea.estado_operario).toBe("finalizada");
      const [[abiertos]] = await pool.query(
        "SELECT COUNT(*) AS n FROM actividad_periodos_trabajo WHERE actividad_id = ? AND fin IS NULL",
        [act.vencida]
      );
      expect(abiertos.n).toBe(0);
      // Repetir el envío no cambia nada.
      const otra = await accion(act.vencida, "finalizar", { id_cliente: uuid() });
      expect(otra.status).toBe(200);
      const iniciar = await accion(act.vencida, "iniciar", { id_cliente: uuid() });
      expect(iniciar.status).toBe(409);
    });

    test("una crítica queda por aprobar", async () => {
      await subirFoto(act.critica, uuid());
      const r = await accion(act.critica, "finalizar", { id_cliente: uuid() });
      expect(r.status).toBe(200);
      expect(r.body.tarea.estado_operario).toBe("por_aprobar");
    });

    test("el operario solo llega a su módulo: el tablero de Producción le da 403", async () => {
      const r = await request(app).get("/produccion/tablero").set(como(ids.operario));
      expect(r.status).toBe(403);
    });
  });

  describe("tablero de Producción", () => {
    test("muestra por operario lo que tiene y las actividades por asignar", async () => {
      const r = await request(app).get("/produccion/tablero").set(como(ids.director));
      expect(r.status).toBe(200);
      const operario = r.body.operarios.find((o) => o.id === ids.operario);
      expect(operario).toMatchObject({ en_pausa: 1, por_aprobar: 1, novedades_abiertas: 0 });
      expect(operario.pendientes).toBeGreaterThanOrEqual(2);
      expect(operario.minutos_semana).toBeGreaterThanOrEqual(0);
      expect(operario.correo).toBeUndefined();
      expect(r.body.por_asignar.map((a) => a.id)).toContain(act.libre);
      expect(r.body.por_asignar.map((a) => a.id)).not.toContain(act.calidad);

      const asignables = await request(app).get("/produccion/asignables").set(como(ids.etapa));
      expect(asignables.status).toBe(200);
      const fila = asignables.body.operarios.find((o) => o.id === ids.operario);
      expect(fila).toMatchObject({
        id: ids.operario,
        nombre: "Prod operario",
        cargo: "Operario de Planta",
        disponibilidad: { clave: expect.any(String), texto: expect.any(String) },
        ocupado_hasta: { minutos_restantes: expect.any(Number) },
      });
      expect(fila.correo).toBeUndefined();
    });
  });

  // Fase 8a-2: quién ve el panel, los indicadores, las alertas, las fotos y "Mi semana".
  describe("panel de cumplimiento (8a-2)", () => {
    const tablero = (usuarioId, consulta = "") =>
      request(app).get(`/produccion/tablero${consulta}`).set(como(usuarioId));

    test("los otros tres supervisores asignan en cualquier etapa", async () => {
      for (const clave of ["jefeEquipos", "jefeInstalaciones", "jefeSoporte"]) {
        const id = await crearActividad(ids.otroProyecto, "calidad_fat", `De ${clave} ${sufijo}`);
        const r = await asignar(ids.otroProyecto, id, ids[clave], {
          responsable_id: ids.operario2,
          fecha_fin: "2099-01-31",
        });
        expect(r.status).toBe(200);
      }
    });

    test("Comercial no ve el panel (403); el perfil dice qué ve cada uno", async () => {
      for (const ruta of [
        "/produccion/tablero",
        "/produccion/novedades",
        "/produccion/asignables",
      ]) {
        const r = await request(app).get(ruta).set(como(ids.comercial));
        expect(r.status).toBe(403);
      }
      const esperado = {
        director: "completo",
        calidad: "completo",
        jefeSoporte: "completo",
        etapa: "etapas",
        etapaOtro: "etapas",
        comercial: null,
        operario: null,
      };
      for (const [clave, alcance] of Object.entries(esperado)) {
        const r = await request(app).get("/auth/perfil").set(como(ids[clave]));
        expect(r.body.usuario.alcance_produccion).toBe(alcance);
      }
    });

    test("el responsable de una etapa ve solo sus etapas, sin indicadores ni horas por persona", async () => {
      const r = await tablero(ids.etapaOtro);
      expect(r.status).toBe(200);
      expect(r.body.alcance).toBe("etapas");
      const visibles = r.body.operarios.map((o) => o.id);
      expect(visibles).toContain(ids.operario2);
      expect(visibles).not.toContain(ids.operario);
      const fila = r.body.operarios.find((o) => o.id === ids.operario2);
      expect(fila.tareas.map((t) => t.id)).toContain(act.ajena);
      // La de calidad_fat del mismo proyecto no es de su etapa.
      expect(fila.tareas.every((t) => t.fase === "produccion")).toBe(true);
      expect(fila.indicadores).toBeUndefined();
      expect(fila.minutos_hoy).toBeUndefined();
      expect(r.body.por_asignar.map((a) => a.id)).not.toContain(act.libre);

      const novedades = await request(app)
        .get("/produccion/novedades?estado=todas")
        .set(como(ids.etapaOtro));
      expect(novedades.status).toBe(200);
      expect(novedades.body.novedades.map((n) => n.id)).not.toContain(ids.novedad);
    });

    test("Calidad y los supervisores ven los indicadores de la semana o del mes", async () => {
      const semana = await tablero(ids.calidad);
      expect(semana.status).toBe(200);
      expect(semana.body.alcance).toBe("completo");
      expect(semana.body.periodo).toBe("semana");
      const mes = await tablero(ids.jefeSoporte, "?periodo=mes");
      expect(mes.status).toBe(200);
      expect(mes.body.periodo).toBe("mes");
      const operario = mes.body.operarios.find((o) => o.id === ids.operario);
      // Finalizó la vencida (tarde) y pidió aprobar la crítica (sin fecha de fin).
      expect(operario.indicadores.plazo).toEqual({ porcentaje: 0, a_tiempo: 0, total: 1 });
      expect(operario.indicadores).toMatchObject({
        utilizacion: { laborables: expect.any(Number) },
        detenido: { total: expect.any(Number) },
        reprocesos: 0,
      });
      expect(operario.disponibilidad.clave).toEqual(expect.any(String));
      expect(operario.meta_semana).toBe(2400);
      const ensamble = operario.tareas.find((t) => t.id === act.ensamble);
      expect(ensamble.avance).toMatchObject({ porcentaje: expect.any(Number) });
      expect(ensamble.fotos.length).toBeGreaterThanOrEqual(1);
      const malo = await tablero(ids.director, "?periodo=anio");
      expect(malo.status).toBe(400);
    });

    test("una tarea que no alcanza a terminarse en la jornada sale en riesgo en las alertas", async () => {
      const hoy = require("../../src/dominio/jornadaLaboral").hoyClave();
      const id = await crearActividad(ids.otroProyecto, "produccion", `Larga ${sufijo}`, {
        fechaFin: hoy,
        responsable: ids.operario2,
      });
      await pool.query("UPDATE proyecto_actividades SET tiempo_estimado_min = 9000 WHERE id = ?", [
        id,
      ]);
      const r = await tablero(ids.director);
      const alerta = r.body.alertas.find((a) => a.actividad_id === id);
      expect(alerta).toMatchObject({ tipo: "en_riesgo", operario_id: ids.operario2 });
    });

    test("la foto de una tarea la ven el panel y la etapa; Comercial y otra etapa no", async () => {
      const [[foto]] = await pool.query(
        `SELECT id FROM archivos_adjuntos
          WHERE tabla = 'proyecto_actividades' AND registro_id = ? AND deleted_at IS NULL LIMIT 1`,
        [act.ensamble]
      );
      const ruta = `/produccion/actividades/${act.ensamble}/fotos/${foto.id}`;
      const director = await request(app).get(ruta).set(como(ids.director));
      expect(director.status).toBe(200);
      expect(director.headers["content-type"]).toMatch(/image\/jpeg/);
      const etapa = await request(app).get(ruta).set(como(ids.etapa));
      expect(etapa.status).toBe(200);
      for (const clave of ["comercial", "etapaOtro"]) {
        const r = await request(app).get(ruta).set(como(ids[clave]));
        expect(r.status).toBe(403);
      }
      const ajena = await request(app)
        .get(`/produccion/actividades/${act.sinFoto}/fotos/${foto.id}`)
        .set(como(ids.director));
      expect(ajena.status).toBe(404);
    });

    test("un periodo abierto desde ayer avisa una vez al operario y a los supervisores, sin cerrarlo", async () => {
      const { generarAvisosPeriodosAbiertos } = require("../../src/servicios/avisosProduccion");
      const [p] = await pool.query(
        `INSERT INTO actividad_periodos_trabajo (actividad_id, usuario_id, inicio)
         VALUES (?, ?, NOW() - INTERVAL 1 DAY)`,
        [act.sinFoto, ids.operario]
      );
      await generarAvisosPeriodosAbiertos(pool);
      await generarAvisosPeriodosAbiertos(pool);
      const [avisos] = await pool.query(
        "SELECT usuario_id, enlace FROM notificaciones WHERE tipo = 'periodo_abierto' AND usuario_id IN (?)",
        [[ids.operario, ids.director, ids.jefeSoporte, ids.calidad, ids.etapa]]
      );
      const de = (id) => avisos.filter((a) => a.usuario_id === id);
      expect(de(ids.operario)).toEqual([
        { usuario_id: ids.operario, enlace: `#/produccion/tarea/${act.sinFoto}` },
      ]);
      expect(de(ids.director)).toEqual([
        {
          usuario_id: ids.director,
          enlace: `#/produccion?operario=${ids.operario}&tarea=${act.sinFoto}`,
        },
      ]);
      expect(de(ids.jefeSoporte)).toHaveLength(1);
      expect(de(ids.calidad)).toHaveLength(0);
      const [[periodo]] = await pool.query(
        "SELECT fin FROM actividad_periodos_trabajo WHERE id = ?",
        [p.insertId]
      );
      expect(periodo.fin).toBeNull();
      await pool.query("UPDATE actividad_periodos_trabajo SET fin = NOW() WHERE id = ?", [
        p.insertId,
      ]);
    });

    test("conexiones: Resumen por etapa, ficha del equipo y Tiempos y KPI", async () => {
      const resumen = await request(app)
        .get(`/proyectos/${ids.proyecto}/resumen-etapas`)
        .set(como(ids.comercial));
      expect(resumen.status).toBe(200);
      const produccion = resumen.body.etapas.find((e) => e.fase === "produccion");
      expect(produccion.mano_de_obra).toMatchObject({
        minutos_estimados: expect.any(Number),
        minutos_reales: expect.any(Number),
        trabajando_ahora: expect.any(Array),
      });
      expect(produccion.mano_de_obra.minutos_estimados).toBeGreaterThanOrEqual(90);

      const equipo = await request(app).get(`/equipos/${ids.equipo}`).set(como(ids.comercial));
      expect(equipo.status).toBe(200);
      const { fabricacion } = equipo.body.equipo;
      const ensamble = fabricacion.find((t) => t.id === act.ensamble);
      expect(ensamble).toMatchObject({ responsable_nombre: "Prod operario" });
      expect(ensamble.trabajaron).toContain("Prod operario");
      expect(ensamble.evidencias).toBeGreaterThanOrEqual(1);

      const kpi = await request(app).get("/tableros/tiempos").set(como(ids.director));
      expect(kpi.status).toBe(200);
      const etapa = kpi.body.tablero.mano_de_obra.find((m) => m.fase === "produccion");
      expect(etapa.minutos_reales).toBeGreaterThanOrEqual(0);
      const material = kpi.body.tablero.detenido.por_tipo.find(
        (t) => t.tipo === "material_no_conforme"
      );
      expect(material).toMatchObject({ texto: "Material dañado o no conforme" });
      expect(material.novedades).toBeGreaterThanOrEqual(1);
    });

    test("Mi semana: horas por día frente a 8 h y lo que finalizó", async () => {
      const r = await request(app).get("/produccion/mi-semana").set(como(ids.operario));
      expect(r.status).toBe(200);
      expect(r.body.semana.dias).toHaveLength(7);
      expect(r.body.semana.meta_semana).toBe(2400);
      expect(r.body.semana.finalizadas).toBeGreaterThanOrEqual(2);
      expect(r.body.semana.a_tiempo).toBe(0);
    });
  });
});
