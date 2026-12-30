const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
// Otras suites que corren a la vez pueden avisar a sus supervisores (novedades, periodos abiertos).
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");
const { documentosHasta, borrarDocumentos } = require("../helpers/fase");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 7a: actividades críticas (evidencia + aprobación de otra persona), causa de retraso y
// cierre verificado (src/dominio/actividadesCriticas.js y src/dominio/cierreProyecto.js).
describirSiHayBD(
  "Actividades críticas, causas de retraso y cierre verificado (integración)",
  () => {
    let app;
    let pool;
    let docs;
    const ids = { proyectos: [] };
    const sufijo = sufijoUnico();

    const como = (usuarioId) => ({
      Authorization: `Bearer ${jwt.sign({ id: usuarioId, rol: "tester" }, process.env.JWT_SECRET)}`,
    });

    async function crearUsuario(nombre, cargo) {
      const [r] = await pool.query(
        `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
       VALUES (?, ?, 'x', 'tester', ?, 1)`,
        [nombre, `${nombre.toLowerCase().replace(/\s+/g, "-")}-${sufijo}@speal.test`, cargo]
      );
      return r.insertId;
    }

    async function crearProyecto(etiqueta, estado) {
      const [r] = await pool.query(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, ?, ?, ?)`,
        [`AC-${etiqueta}-${sufijo}`, ids.cliente, `Proyecto ${etiqueta}`, estado, ids.jefe]
      );
      ids.proyectos.push(r.insertId);
      return r.insertId;
    }

    async function actividades(proyectoId) {
      const r = await request(app).get(`/proyectos/${proyectoId}/actividades`).set(como(ids.jefe));
      expect(r.status).toBe(200);
      return r.body.actividades;
    }

    const porDescripcion = (lista, descripcion) => lista.find((a) => a.descripcion === descripcion);

    async function subirEvidencia(actividadId) {
      await pool.query(
        `INSERT INTO archivos_adjuntos
        (tabla, registro_id, nombre_archivo, mime_type, tamano_bytes, drive_file_id, subido_por)
       VALUES ('proyecto_actividades', ?, 'evidencia.pdf', 'application/pdf', 10, 'local-x', ?)`,
        [actividadId, ids.tecnico]
      );
    }

    const poner = (proyectoId, actividadId, usuarioId, datos) =>
      request(app)
        .put(`/proyectos/${proyectoId}/actividades/${actividadId}`)
        .set(como(usuarioId))
        .send(datos);

    const decidir = (proyectoId, actividadId, usuarioId, datos) =>
      request(app)
        .post(`/proyectos/${proyectoId}/actividades/${actividadId}/aprobacion`)
        .set(como(usuarioId))
        .send(datos);

    beforeAll(async () => {
      process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
      pool = crearPool();
      ids.jefe = await crearUsuario("Jefe AC", "Jefe de Proyectos");
      ids.director = await crearUsuario("Director AC", "Director de Operaciones y Producción");
      ids.tecnico = await crearUsuario("Compras AC", "Coordinador de Compras");
      const [c] = await pool.query(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente AC', 'NIT', ?, ?)`,
        [`AC-${sufijo}`, ids.jefe]
      );
      ids.cliente = c.insertId;
      app = crearApp();
      // Pasa de Prospecto a Planeación por la API: así siembra la plantilla.
      ids.proyecto = await crearProyecto("PLA", "prospecto");
      const r = await request(app)
        .patch(`/proyectos/${ids.proyecto}/estado`)
        .set(como(ids.jefe))
        .send({ estado: "planeacion" });
      expect(r.status).toBe(200);
    });

    afterAll(async () => {
      const proyectos = ids.proyectos;
      const usuarios = [ids.jefe, ids.director, ids.tecnico];
      await pool.query("DELETE FROM archivos_adjuntos WHERE subido_por IN (?)", [usuarios]);
      await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [proyectos]);
      await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id IN (?)", [proyectos]);
      await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id IN (?)", [
        proyectos,
      ]);
      await borrarDocumentos(pool, docs);
      await pool.query("DELETE FROM proyectos WHERE id IN (?)", [proyectos]);
      await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
      await pool.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [usuarios]);
      await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
      await borrarUsuariosConAvisos(pool, usuarios);
      await pool.end();
    });

    describe("actividades críticas", () => {
      test("las de la lista nacen críticas al sembrar la fase; las de documento no", async () => {
        const lista = await actividades(ids.proyecto);
        expect(porDescripcion(lista, "Validar información inicial del proyecto").es_critica).toBe(
          1
        );
        expect(porDescripcion(lista, "Definir entregables del proyecto").es_critica).toBe(1);
        expect(porDescripcion(lista, "Revisar solicitud del cliente").es_critica).toBe(0);
        expect(porDescripcion(lista, "Crear proyecto en el sistema").es_critica).toBe(0);
      });

      test("finalizarla pide evidencia; con evidencia queda por aprobar y avisa al responsable", async () => {
        const a = porDescripcion(
          await actividades(ids.proyecto),
          "Validar información inicial del proyecto"
        );
        const sin = await poner(ids.proyecto, a.id, ids.tecnico, { estado: "completada" });
        expect(sin.status).toBe(409);
        expect(sin.body.error).toMatch(/es crítica: para finalizarla sube al menos una evidencia/);

        await subirEvidencia(a.id);
        const r = await poner(ids.proyecto, a.id, ids.tecnico, { estado: "completada" });
        expect(r.status).toBe(200);
        expect(r.body.actividad.estado).toBe("por_aprobar");
        expect(r.body.actividad.completada_por).toBe(ids.tecnico);

        const [avisos] = await pool.query(
          "SELECT tipo FROM notificaciones WHERE usuario_id = ? AND tipo = 'actividad_por_aprobar'",
          [ids.jefe]
        );
        expect(avisos.length).toBe(1);

        // Pedir finalizar otra vez no la saca de por aprobar.
        const otra = await poner(ids.proyecto, a.id, ids.tecnico, { estado: "completada" });
        expect(otra.status).toBe(200);
        expect(otra.body.actividad.estado).toBe("por_aprobar");
        ids.criticaA = a.id;
      });

      test("la aprueba otra persona con el permiso; queda la transición y la auditoría", async () => {
        const sinPermiso = await decidir(ids.proyecto, ids.criticaA, ids.tecnico, {
          aprobar: true,
        });
        expect(sinPermiso.status).toBe(403);
        expect(sinPermiso.body.error).toMatch(/Aprobar actividades críticas/);

        const r = await decidir(ids.proyecto, ids.criticaA, ids.director, { aprobar: true });
        expect(r.status).toBe(200);
        expect(r.body.actividad.estado).toBe("completada");
        expect(r.body.actividad.aprobada_por).toBe(ids.director);
        expect(r.body.actividad.aprobada_en).toBeTruthy();

        const [transiciones] = await pool.query(
          `SELECT estado_anterior, estado_nuevo FROM transiciones_estado
          WHERE entidad = 'actividad' AND registro_id = ? ORDER BY id`,
          [ids.criticaA]
        );
        expect(transiciones.map((t) => t.estado_nuevo)).toEqual(["por_aprobar", "completada"]);
        const [auditoria] = await pool.query(
          "SELECT id FROM auditoria WHERE tabla = 'proyecto_actividades' AND registro_id = ? AND usuario_id = ?",
          [ids.criticaA, ids.director]
        );
        expect(auditoria.length).toBe(1);
        const [avisos] = await pool.query(
          "SELECT id FROM notificaciones WHERE usuario_id = ? AND tipo = 'actividad_aprobada'",
          [ids.tecnico]
        );
        expect(avisos.length).toBe(1);

        const otraVez = await decidir(ids.proyecto, ids.criticaA, ids.director, { aprobar: true });
        expect(otraVez.status).toBe(409);
      });

      test("quien la finalizó no la aprueba; devolverla pide el motivo y la deja en curso", async () => {
        const a = porDescripcion(
          await actividades(ids.proyecto),
          "Definir entregables del proyecto"
        );
        await subirEvidencia(a.id);
        const r = await poner(ids.proyecto, a.id, ids.jefe, { estado: "completada" });
        expect(r.body.actividad.estado).toBe("por_aprobar");

        const propia = await decidir(ids.proyecto, a.id, ids.jefe, { aprobar: true });
        expect(propia.status).toBe(403);
        expect(propia.body.error).toMatch(/otra persona/);

        const sinMotivo = await decidir(ids.proyecto, a.id, ids.director, { aprobar: false });
        expect(sinMotivo.status).toBe(400);

        const devuelta = await decidir(ids.proyecto, a.id, ids.director, {
          aprobar: false,
          motivo: "La evidencia no es la lista de entregables",
        });
        expect(devuelta.status).toBe(200);
        expect(devuelta.body.actividad.estado).toBe("en_curso");
        expect(devuelta.body.actividad.completada_por).toBeNull();
        const [avisos] = await pool.query(
          "SELECT mensaje FROM notificaciones WHERE usuario_id = ? AND tipo = 'actividad_devuelta'",
          [ids.jefe]
        );
        expect(avisos[0].mensaje).toMatch(/La evidencia no es la lista de entregables/);
      });

      test("marcar o desmarcar una crítica pide el permiso y no aplica a las de documento", async () => {
        const lista = await actividades(ids.proyecto);
        const normal = porDescripcion(lista, "Revisar alcance técnico");
        const sinPermiso = await poner(ids.proyecto, normal.id, ids.tecnico, { es_critica: true });
        expect(sinPermiso.status).toBe(403);
        const r = await poner(ids.proyecto, normal.id, ids.jefe, { es_critica: true });
        expect(r.status).toBe(200);
        expect(r.body.actividad.es_critica).toBe(1);

        const deDocumento = porDescripcion(lista, "Crear proyecto en el sistema");
        const doc = await poner(ids.proyecto, deDocumento.id, ids.jefe, { es_critica: true });
        expect(doc.status).toBe(409);

        const aprobada = await poner(ids.proyecto, ids.criticaA, ids.jefe, { es_critica: false });
        expect(aprobada.status).toBe(409);
        expect(aprobada.body.error).toMatch(/reábrela/);
      });

      test("quitar una crítica pide el permiso", async () => {
        const a = porDescripcion(await actividades(ids.proyecto), "Revisar alcance técnico");
        const sinPermiso = await request(app)
          .delete(`/proyectos/${ids.proyecto}/actividades/${a.id}`)
          .set(como(ids.tecnico));
        expect(sinPermiso.status).toBe(403);
        const r = await request(app)
          .delete(`/proyectos/${ids.proyecto}/actividades/${a.id}`)
          .set(como(ids.jefe));
        expect(r.status).toBe(204);
      });

      test("reabrir una aprobada borra la aprobación", async () => {
        const r = await poner(ids.proyecto, ids.criticaA, ids.jefe, { estado: "pendiente" });
        expect(r.status).toBe(200);
        expect(r.body.actividad.aprobada_por).toBeNull();
        expect(r.body.actividad.completada_por).toBeNull();
      });
    });

    describe("causa de retraso", () => {
      test("finalizar después de la fecha de fin pide la causa (y el detalle si es otra)", async () => {
        const a = porDescripcion(await actividades(ids.proyecto), "Revisar solicitud del cliente");
        await pool.query(
          "UPDATE proyecto_actividades SET fecha_inicio = '2026-01-01', fecha_fin = '2026-01-05' WHERE id = ?",
          [a.id]
        );
        const sinCausa = await poner(ids.proyecto, a.id, ids.tecnico, { estado: "completada" });
        expect(sinCausa.status).toBe(409);
        expect(sinCausa.body.requiere).toBe("causa_retraso");
        expect(sinCausa.body.error).toMatch(/después de su fecha de fin \(05\/01\/2026\)/);

        const otraSinDetalle = await poner(ids.proyecto, a.id, ids.tecnico, {
          estado: "completada",
          causa_retraso: "otra",
        });
        expect(otraSinDetalle.status).toBe(409);
        expect(otraSinDetalle.body.requiere).toBe("causa_retraso_detalle");

        const invalida = await poner(ids.proyecto, a.id, ids.tecnico, {
          estado: "completada",
          causa_retraso: "lluvia",
        });
        expect(invalida.status).toBe(400);

        const r = await poner(ids.proyecto, a.id, ids.tecnico, {
          estado: "completada",
          causa_retraso: "cliente",
          causa_retraso_detalle: "El cliente envió la solicitud tarde",
        });
        expect(r.status).toBe(200);
        expect(r.body.actividad.estado).toBe("completada");
        expect(r.body.actividad.causa_retraso).toBe("cliente");
        expect(r.body.actividad.causa_retraso_detalle).toBe("El cliente envió la solicitud tarde");

        const reabierta = await poner(ids.proyecto, a.id, ids.tecnico, { estado: "pendiente" });
        expect(reabierta.body.actividad.causa_retraso).toBeNull();
      });

      test("a tiempo no la pide ni la guarda", async () => {
        const a = porDescripcion(await actividades(ids.proyecto), "Definir línea de negocio");
        const r = await poner(ids.proyecto, a.id, ids.tecnico, {
          estado: "completada",
          causa_retraso: "cliente",
        });
        expect(r.status).toBe(200);
        expect(r.body.actividad.causa_retraso).toBeNull();
      });
    });

    describe("cierre verificado", () => {
      test("pide lo técnico, lo documental, lo administrativo y lo contractual", async () => {
        const id = await crearProyecto("SEG", "seguimiento");
        docs = await documentosHasta(pool, id, "cerrado");
        // Una crítica por aprobar: está sin completar, así que primero lo dicen las pendientes.
        await pool.query(
          `INSERT INTO proyecto_actividades (proyecto_id, fase, categoria, descripcion, estado, es_critica)
         VALUES (?, 'sat', 'Cierre', 'Cargar evidencias SAT', 'por_aprobar', 1)`,
          [id]
        );
        const cerrar = () =>
          request(app).patch(`/proyectos/${id}/estado`).set(como(ids.jefe)).send({
            estado: "cerrado",
          });
        const pendientes = await cerrar();
        expect(pendientes.status).toBe(409);
        expect(pendientes.body.pendientes).toEqual({ sat: 1 });

        // La pantalla ve lo que falta para cerrar desde Seguimiento.
        const fase = await request(app).get(`/proyectos/${id}/fase`).set(como(ids.jefe));
        expect(fase.status).toBe(200);
        expect(fase.body.fase.faltantes.map((f) => f.clave)).toEqual([
          "cierre_criticas",
          "cierre_oc",
          "cierre_requisiciones",
        ]);
        expect(fase.body.fase.faltantes[1].etiqueta).toBe(
          "Administrativo: Órdenes de compra pagadas o contabilizadas (1 sin pagar)"
        );

        await pool.query(
          "UPDATE proyecto_actividades SET estado = 'completada', aprobada_en = NOW() WHERE proyecto_id = ?",
          [id]
        );
        const administrativo = await cerrar();
        expect(administrativo.status).toBe(409);
        expect(administrativo.body.faltantes.map((f) => f.clave)).toEqual([
          "cierre_oc",
          "cierre_requisiciones",
        ]);
        expect(administrativo.body.error).toMatch(/^No se puede cerrar AC-SEG-/);

        await pool.query("UPDATE ordenes_compra SET estado = 'paga' WHERE id = ?", [docs.orden]);
        await pool.query("UPDATE requisiciones SET estado = 'cerrada' WHERE id = ?", [
          docs.requisicion,
        ]);
        // Un equipo cuya última FAT no es conforme también lo impide.
        await pool.query("UPDATE pruebas_fat SET resultado = 'no_conforme' WHERE id = ?", [
          docs.fat,
        ]);
        const tecnico = await cerrar();
        expect(tecnico.body.faltantes.map((f) => f.clave)).toEqual(["cierre_fat"]);
        await pool.query("UPDATE pruebas_fat SET resultado = 'conforme' WHERE id = ?", [docs.fat]);

        const cerrado = await cerrar();
        expect(cerrado.status).toBe(200);
        expect(cerrado.body.proyecto.estado).toBe("cerrado");
      });
    });
  }
);
