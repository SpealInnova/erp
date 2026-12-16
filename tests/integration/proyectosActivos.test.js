const jwt = require("jsonwebtoken");
const request = require("supertest");
const { sufijoUnico } = require("../helpers/unico");

jest.mock("../../src/servicios/archivosDrive", () => ({
  subirArchivo: jest.fn().mockResolvedValue({
    driveFileId: "fake-drive-id",
    driveEnlace: "https://drive.google.com/file/d/fake-drive-id/view",
  }),
  crearCarpeta: jest.fn().mockResolvedValue({ id: "fake-folder-id" }),
}));
jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));

const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Solo se ligan documentos a proyectos activos (ni cerrados ni cancelados), y
// un proyecto no se cierra con actividades sin completar.
describirSiHayBD("Proyectos activos y cierre con actividades completas (integración)", () => {
  let app;
  let pool;
  const ids = { proyectos: [] };
  const sufijo = sufijoUnico();

  const como = () => ({
    Authorization: `Bearer ${jwt.sign({ id: ids.usuario, rol: "tester" }, process.env.JWT_SECRET)}`,
  });

  async function crearProyecto(etiqueta, estado, { eliminado = false } = {}) {
    const [r] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        `PA-${etiqueta}-${sufijo}`,
        ids.cliente,
        `Proyecto ${etiqueta} ${sufijo}`,
        estado,
        ids.usuario,
        eliminado ? new Date() : null,
      ]
    );
    ids.proyectos.push(r.insertId);
    return r.insertId;
  }

  async function crearEquipo(serie, proyectoId) {
    await pool.query(
      `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, descripcion, origen, created_by)
       VALUES (?, ?, ?, 'Equipo de prueba', 'historico', ?)`,
      [serie, ids.cliente, proyectoId, ids.usuario]
    );
  }

  async function crearActividad(proyectoId, fase, estado) {
    await pool.query(
      `INSERT INTO proyecto_actividades (proyecto_id, fase, categoria, descripcion, estado)
       VALUES (?, ?, 'General', ?, ?)`,
      [proyectoId, fase, `Actividad ${fase} ${sufijo}`, estado]
    );
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    const [u] = await pool.query(
      `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
       VALUES ('Usuaria PA', ?, 'x', 'tester', 'Gerente General', 1)`,
      [`pa-${sufijo}@speal.test`]
    );
    ids.usuario = u.insertId;
    const [c] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente PA', 'NIT', ?, ?)`,
      [`PA-${sufijo}`, ids.usuario]
    );
    ids.cliente = c.insertId;

    ids.activo = await crearProyecto("ACT", "planeacion");
    ids.cerrado = await crearProyecto("CER", "cerrado");
    ids.cancelado = await crearProyecto("CAN", "cancelado");
    ids.borrado = await crearProyecto("BOR", "planeacion", { eliminado: true });
    // se elimina más adelante, con un reporte ya ligado (prueba de evidencias)
    ids.eliminado = await crearProyecto("ELI", "planeacion");

    ids.serieActivo = `PA-SA-${sufijo}`;
    ids.serieCerrado = `PA-SC-${sufijo}`;
    ids.serieEliminado = `PA-SE-${sufijo}`;
    await crearEquipo(ids.serieActivo, ids.activo);
    await crearEquipo(ids.serieCerrado, ids.cerrado);
    await crearEquipo(ids.serieEliminado, ids.eliminado);

    app = crearApp();
  });

  afterAll(async () => {
    const proyectos = ids.proyectos;
    await pool.query("DELETE FROM archivos_adjuntos WHERE subido_por = ?", [ids.usuario]);
    await pool.query("DELETE FROM proyecto_drive_carpetas WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM reportes_servicio_tecnico WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM actas_cierre_satisfaccion WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM actas_entrega_equipos WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM equipos WHERE cliente_id = ?", [ids.cliente]);
    await pool.query("DELETE FROM tareas WHERE created_by = ?", [ids.usuario]);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id IN (?)", [proyectos]);
    await pool.query("DELETE FROM notificaciones WHERE usuario_id = ?", [ids.usuario]);
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [ids.usuario]);
    await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  describe("lista de proyectos para los formularios", () => {
    const idsDe = (r) => r.body.proyectos.map((p) => p.id);

    test("activos=1 deja fuera los cerrados, cancelados y eliminados", async () => {
      const r = await request(app).get(`/proyectos?activos=1&q=${sufijo}`).set(como());
      expect(r.status).toBe(200);
      expect(idsDe(r)).toContain(ids.activo);
      for (const id of [ids.cerrado, ids.cancelado, ids.borrado]) {
        expect(idsDe(r)).not.toContain(id);
      }
    });

    test("incluir trae el proyecto actual del documento aunque esté cerrado", async () => {
      const r = await request(app)
        .get(`/proyectos?activos=1&incluir=${ids.cerrado}&q=${sufijo}`)
        .set(como());
      expect(idsDe(r)).toEqual(expect.arrayContaining([ids.activo, ids.cerrado]));
      expect(idsDe(r)).not.toContain(ids.cancelado);
    });

    test("sin activos=1 la lista sigue mostrando todos (historial)", async () => {
      const r = await request(app).get(`/proyectos?q=${sufijo}`).set(como());
      expect(idsDe(r)).toEqual(expect.arrayContaining([ids.activo, ids.cerrado, ids.cancelado]));
      expect(idsDe(r)).not.toContain(ids.borrado);
    });
  });

  describe("no se crean documentos en un proyecto cerrado o cancelado", () => {
    const rechaza = async (ruta, datos, texto = "elige un proyecto activo") => {
      const r = await request(app).post(ruta).set(como()).send(datos);
      expect(r.status).toBe(400);
      expect(r.body.error).toContain(texto);
    };

    test("reporte de servicio", async () => {
      await rechaza("/reportes-servicio-tecnico", {
        equipo_numero_serie: ids.serieActivo,
        cliente_id: ids.cliente,
        proyecto_id: ids.cerrado,
        tipo_servicio: "mantenimiento_preventivo",
      });
    });

    test("reporte de un equipo cuyo proyecto está cerrado, sin indicar otro", async () => {
      await rechaza(
        "/reportes-servicio-tecnico",
        {
          equipo_numero_serie: ids.serieCerrado,
          cliente_id: ids.cliente,
          tipo_servicio: "garantia",
        },
        `El proyecto del equipo ${ids.serieCerrado} (PA-CER-${sufijo}) está cerrado`
      );
      // en un proyecto activo del mismo cliente (p. ej. un contrato) sí queda
      const r = await request(app).post("/reportes-servicio-tecnico").set(como()).send({
        equipo_numero_serie: ids.serieCerrado,
        cliente_id: ids.cliente,
        proyecto_id: ids.activo,
        tipo_servicio: "garantia",
      });
      expect(r.status).toBe(201);
      expect(r.body.reporte.proyecto_id).toBe(ids.activo);
    });

    test("actas, requisición, expediente, equipo y tarea", async () => {
      await rechaza("/actas-entrega-equipos", {
        proyecto_id: ids.cerrado,
        cliente_id: ids.cliente,
        objeto: "Entrega",
        receptor_nombre: "Receptor",
        items: [{ no_serializado: true, descripcion_equipo: "Equipo", cantidad: 1, cumple: "si" }],
      });
      await rechaza("/actas-cierre-satisfaccion", {
        proyecto_id: ids.cancelado,
        cliente_id: ids.cliente,
        // el proyecto se revisa antes que el acta de entrega
        acta_entrega_id: 999999999,
        tipo_entrega: "venta",
        tipo_documento_referencia: "contrato",
        objeto: "Cierre",
        receptor_cliente_nombre: "Receptor",
        items: [{ elemento: "Equipo", cantidad: 1, cumple: "si" }],
      });
      await rechaza("/requisiciones", {
        numero_requisicion: `REQ-PA-${sufijo}`,
        proyecto_id: ids.cerrado,
        procedencia: "nacional",
        items: [{ descripcion: "Tornillo", cantidad: 1, unidad: "und" }],
      });
      await rechaza("/expedientes-diseno", {
        proyecto_id: ids.cerrado,
        producto_nombre: "Producto",
        modelo: `PA-MOD-${sufijo}`,
        responsable_diseno_id: ids.usuario,
      });
      await rechaza("/equipos", {
        numero_serie: `PA-NUEVO-${sufijo}`,
        cliente_id: ids.cliente,
        proyecto_id: ids.cerrado,
        descripcion: "Equipo histórico",
      });
      await rechaza("/tareas", { titulo: "Tarea PA", proyecto_id: ids.cancelado });
    });
  });

  describe("documentos que ya estaban en un proyecto que luego se cerró", () => {
    beforeAll(async () => {
      const r = await request(app).post("/reportes-servicio-tecnico").set(como()).send({
        equipo_numero_serie: ids.serieActivo,
        cliente_id: ids.cliente,
        proyecto_id: ids.activo,
        tipo_servicio: "inspeccion",
      });
      ids.reporteViejo = r.body.reporte.id;
      ids.proyectoQueSeCierra = await crearProyecto("VIEJO", "planeacion");
      await pool.query("UPDATE reportes_servicio_tecnico SET proyecto_id = ? WHERE id = ?", [
        ids.proyectoQueSeCierra,
        ids.reporteViejo,
      ]);
      await pool.query("UPDATE proyectos SET estado = 'cerrado' WHERE id = ?", [
        ids.proyectoQueSeCierra,
      ]);
    });

    test("se editan sus otros datos (el formulario reenvía el mismo proyecto)", async () => {
      const r = await request(app)
        .put(`/reportes-servicio-tecnico/${ids.reporteViejo}`)
        .set(como())
        .send({
          equipo_numero_serie: ids.serieActivo,
          cliente_id: ids.cliente,
          proyecto_id: ids.proyectoQueSeCierra,
          tipo_servicio: "inspeccion",
          hallazgos: "Sin novedad",
        });
      expect(r.status).toBe(200);
      expect(r.body.reporte.hallazgos).toBe("Sin novedad");
    });

    test("pero no se mueven a otro proyecto cerrado", async () => {
      const r = await request(app)
        .put(`/reportes-servicio-tecnico/${ids.reporteViejo}`)
        .set(como())
        .send({ proyecto_id: ids.cerrado });
      expect(r.status).toBe(400);
    });
  });

  describe("evidencias", () => {
    test("en un documento cuyo proyecto se eliminó: mensaje claro, no 'Error interno'", async () => {
      const [r] = await pool.query(
        `INSERT INTO reportes_servicio_tecnico
           (numero_reporte, equipo_numero_serie, cliente_id, proyecto_id, tipo_servicio,
            tecnico_responsable_id, created_by)
         VALUES (?, ?, ?, ?, 'inspeccion', ?, ?)`,
        [
          `RST-PA-${sufijo}`,
          ids.serieEliminado,
          ids.cliente,
          ids.eliminado,
          ids.usuario,
          ids.usuario,
        ]
      );
      await pool.query("UPDATE proyectos SET deleted_at = NOW() WHERE id = ?", [ids.eliminado]);

      const respuesta = await request(app)
        .post("/archivos-adjuntos")
        .set(como())
        .field("tabla", "reportes_servicio_tecnico")
        .field("registro_id", String(r.insertId))
        .attach("archivo", Buffer.from("%PDF-1.4"), {
          filename: "evidencia.pdf",
          contentType: "application/pdf",
        });
      expect(respuesta.status).toBe(400);
      expect(respuesta.body.error).toBe(
        "El proyecto de este documento ya no existe. Edítalo, elige un proyecto activo y vuelve a subir la evidencia."
      );
    });

    test("en un documento de un proyecto cerrado sí se pueden subir", async () => {
      const respuesta = await request(app)
        .post("/archivos-adjuntos")
        .set(como())
        .field("tabla", "reportes_servicio_tecnico")
        .field("registro_id", String(ids.reporteViejo))
        .attach("archivo", Buffer.from("%PDF-1.4"), {
          filename: "acta-firmada.pdf",
          contentType: "application/pdf",
        });
      expect(respuesta.status).toBe(201);
    });
  });

  describe("cierre del proyecto", () => {
    const cambiarA = (id, estado) =>
      request(app).patch(`/proyectos/${id}/estado`).set(como()).send({ estado });

    test("no se cierra con actividades sin completar y dice cuáles faltan", async () => {
      const id = await crearProyecto("SEG", "seguimiento");
      await crearActividad(id, "diseno", "pendiente");
      await crearActividad(id, "sat", "en_curso");
      await crearActividad(id, "planeacion", "completada");

      const r = await cambiarA(id, "cerrado");
      expect(r.status).toBe(409);
      expect(r.body.error).toBe(
        `No se puede cerrar PA-SEG-${sufijo}: faltan 2 actividades por completar (Diseño 1, SAT 1). Complétalas o quita las que no apliquen.`
      );
      expect(r.body.pendientes).toEqual({ diseno: 1, sat: 1 });

      // una actividad quitada del Gantt no cuenta
      await pool.query(
        "UPDATE proyecto_actividades SET deleted_at = NOW() WHERE proyecto_id = ? AND fase = 'sat'",
        [id]
      );
      await pool.query(
        "UPDATE proyecto_actividades SET estado = 'completada' WHERE proyecto_id = ?",
        [id]
      );
      // Cierre verificado (Fase 7a): sin actas no se cierra.
      const sinActas = await cambiarA(id, "cerrado");
      expect(sinActas.status).toBe(409);
      expect(sinActas.body.faltantes.map((f) => f.clave)).toEqual([
        "cierre_acta_entrega",
        "cierre_acta_cierre",
      ]);
      await pool.query(
        `INSERT INTO actas_entrega_equipos
          (numero_acta, proyecto_id, cliente_id, objeto, entregante_id, receptor_nombre, fecha_elaboracion)
         VALUES (?, ?, ?, 'Entrega', ?, 'Receptor', '2026-11-01')`,
        [`AE-PA-${sufijo}`, id, ids.cliente, ids.usuario]
      );
      await pool.query(
        `INSERT INTO actas_cierre_satisfaccion
          (numero_acta, proyecto_id, cliente_id, tipo_entrega, tipo_documento_referencia, objeto,
           responsable_entrega_id, receptor_cliente_nombre, fecha_elaboracion)
         VALUES (?, ?, ?, 'venta', 'contrato', 'Cierre', ?, 'Receptor', '2026-11-10')`,
        [`ACS-PA-${sufijo}`, id, ids.cliente, ids.usuario]
      );
      const cerrado = await cambiarA(id, "cerrado");
      expect(cerrado.status).toBe(200);
      expect(cerrado.body.proyecto.estado).toBe("cerrado");
    });

    test("cancelar sí se puede con actividades pendientes", async () => {
      const id = await crearProyecto("CANC", "seguimiento");
      await crearActividad(id, "diseno", "pendiente");
      const r = await cambiarA(id, "cancelado");
      expect(r.status).toBe(200);
    });
  });
});
