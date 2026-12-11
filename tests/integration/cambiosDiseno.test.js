const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { impactoCompleto, borrarImpacto } = require("../helpers/impacto");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("Cambios de diseño (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let clienteId;
  let proyectoId;
  let expedienteId;
  let requisicionId;
  let equipoId;
  let token;
  const correoUsuario = `cambios-diseno-test-${Date.now()}@speal.test`;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();

    const passwordHash = await bcrypt.hash("ClaveSegura123", 10);
    const [usuario] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, ?, 'tester', 'Gerente General', 1)",
      ["Usuario de prueba", correoUsuario, passwordHash]
    );
    usuarioId = usuario.insertId;
    token = jwt.sign(
      { id: usuarioId, correo: correoUsuario, rol: "tester" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const [cliente] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES (?, 'NIT', ?, ?)`,
      ["Cliente para Cambios", `CA-TEST-${Date.now()}`, usuarioId]
    );
    clienteId = cliente.insertId;

    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto para Cambios', 'prospecto', ?)`,
      [`PRY-${sufijoUnico()}`, clienteId, usuarioId]
    );
    proyectoId = proyecto.insertId;

    const [expediente] = await pool.query(
      `INSERT INTO expedientes_diseno (codigo_expediente, proyecto_id, producto_nombre, responsable_diseno_id, estado_liberacion)
       VALUES (?, ?, 'Producto de prueba', ?, 'pendiente')`,
      [`EXP-${sufijoUnico()}`, proyectoId, usuarioId]
    );
    expedienteId = expediente.insertId;

    // Hecho con la versión 1: una línea de requisición desde la BOM y un equipo.
    const [bom] = await pool.query(
      "INSERT INTO bom_items (expediente_id, descripcion, unidad, cantidad) VALUES (?, 'Válvula', 'und', 1)",
      [expedienteId]
    );
    const [requisicion] = await pool.query(
      `INSERT INTO requisiciones (numero_requisicion, proyecto_id, solicitante_id, procedencia, estado)
       VALUES (?, ?, ?, 'nacional', 'solicitada')`,
      [`REQ-${sufijoUnico()}`, proyectoId, usuarioId]
    );
    requisicionId = requisicion.insertId;
    await pool.query(
      `INSERT INTO requisicion_items (requisicion_id, bom_item_id, version_diseno, descripcion, cantidad, unidad)
       VALUES (?, ?, 1, 'Válvula', 1, 'und')`,
      [requisicionId, bom.insertId]
    );
    const [equipo] = await pool.query(
      `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, expediente_id, version_diseno, descripcion, origen)
       VALUES (?, ?, ?, ?, 1, 'Equipo v1', 'expediente')`,
      [`SN-CA-${sufijoUnico()}`, clienteId, proyectoId, expedienteId]
    );
    equipoId = equipo.insertId;

    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [usuarioId]);
    await pool.query("DELETE FROM requisicion_items WHERE requisicion_id = ?", [requisicionId]);
    await pool.query("DELETE FROM requisiciones WHERE id = ?", [requisicionId]);
    await pool.query("DELETE FROM bom_items WHERE expediente_id = ?", [expedienteId]);
    await pool.query("DELETE FROM equipos WHERE id = ?", [equipoId]);
    await borrarImpacto(pool, expedienteId);
    await pool.query("DELETE FROM cambios_diseno WHERE expediente_id = ?", [expedienteId]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id = ?", [expedienteId]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [proyectoId]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [clienteId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [usuarioId]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });
  let cambioId;
  // Aprobar exige la evaluación de impacto completa (Fase 6c).
  const evaluarImpacto = async (id) => {
    const respuesta = await request(app)
      .put(`/expedientes-diseno/${expedienteId}/cambios-diseno/${id}/impacto`)
      .set(autorizacion())
      .send(impactoCompleto());
    expect(respuesta.status).toBe(200);
  };

  test("rechaza crear en un expediente inexistente", async () => {
    const respuesta = await request(app)
      .post("/expedientes-diseno/999999999/cambios-diseno")
      .set(autorizacion())
      .send({ descripcion: "Cambio de material" });
    expect(respuesta.status).toBe(404);
  });

  test("crea el primer cambio con numero 1 y estado pendiente por defecto", async () => {
    const respuesta = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/cambios-diseno`)
      .set(autorizacion())
      .send({ descripcion: "Cambio de material", motivo: "Disponibilidad del proveedor" });
    expect(respuesta.status).toBe(201);
    cambioId = respuesta.body.cambio.id;
    expect(respuesta.body.cambio.expediente_id).toBe(expedienteId);
    expect(respuesta.body.cambio.numero).toBe(1);
    expect(respuesta.body.cambio.estado).toBe("pendiente");
  });

  test("el segundo cambio recibe el consecutivo siguiente", async () => {
    const respuesta = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/cambios-diseno`)
      .set(autorizacion())
      .send({ descripcion: "Cambio de tolerancia" });
    expect(respuesta.status).toBe(201);
    expect(respuesta.body.cambio.numero).toBe(2);
  });

  test("lista los cambios del expediente", async () => {
    const respuesta = await request(app)
      .get(`/expedientes-diseno/${expedienteId}/cambios-diseno`)
      .set(autorizacion());
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cambios).toHaveLength(2);
  });

  test("al marcar un cambio como aprobado, aprobado_por y aprobado_en se llenan solos", async () => {
    await evaluarImpacto(cambioId);
    const respuesta = await request(app)
      .put(`/expedientes-diseno/${expedienteId}/cambios-diseno/${cambioId}`)
      .set(autorizacion())
      .send({ estado: "aprobado" });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.cambio.estado).toBe("aprobado");
    expect(respuesta.body.cambio.aprobado_por).toBe(usuarioId);
    expect(respuesta.body.cambio.aprobado_en).not.toBeNull();
  });

  const versionVigente = async () => {
    const [[fila]] = await pool.query(
      "SELECT version_diseno FROM expedientes_diseno WHERE id = ?",
      [expedienteId]
    );
    return fila.version_diseno;
  };

  test("aprobar un cambio sube la versión del diseño y lo deja en la auditoría", async () => {
    const [[cambio]] = await pool.query("SELECT version_nueva FROM cambios_diseno WHERE id = ?", [
      cambioId,
    ]);
    expect(cambio.version_nueva).toBe(2);
    expect(await versionVigente()).toBe(2);
    const [auditoria] = await pool.query(
      `SELECT datos_nuevos FROM auditoria
       WHERE tabla = 'expedientes_diseno' AND registro_id = ? AND usuario_id = ?`,
      [expedienteId, usuarioId]
    );
    expect(auditoria).toHaveLength(1);
    const datos = auditoria[0].datos_nuevos;
    expect((typeof datos === "string" ? JSON.parse(datos) : datos).version_diseno).toBe(2);
  });

  test("reenviar la aprobación, o rechazarlo y volverlo a aprobar, no sube la versión otra vez", async () => {
    const ruta = `/expedientes-diseno/${expedienteId}/cambios-diseno/${cambioId}`;
    for (const estado of ["aprobado", "rechazado", "aprobado"]) {
      const respuesta = await request(app).put(ruta).set(autorizacion()).send({ estado });
      expect(respuesta.status).toBe(200);
      expect(respuesta.body.cambio.version_nueva).toBe(2);
    }
    expect(await versionVigente()).toBe(2);
  });

  test("el cambio aprobado lista las requisiciones y los equipos que quedaron con la versión anterior", async () => {
    const respuesta = await request(app)
      .get(`/expedientes-diseno/${expedienteId}/cambios-diseno`)
      .set(autorizacion());
    expect(respuesta.status).toBe(200);
    const aprobado = respuesta.body.cambios.find((c) => c.id === cambioId);
    expect(aprobado.con_version_anterior.requisiciones).toEqual([
      expect.objectContaining({ id: requisicionId, version_diseno: 1, lineas: 1 }),
    ]);
    expect(aprobado.con_version_anterior.equipos).toEqual([
      expect.objectContaining({ id: equipoId, version_diseno: 1 }),
    ]);
    const pendiente = respuesta.body.cambios.find((c) => c.id !== cambioId);
    expect(pendiente.con_version_anterior).toBeUndefined();
  });

  test("dos aprobaciones a la vez dejan versiones distintas", async () => {
    const base = `/expedientes-diseno/${expedienteId}/cambios-diseno`;
    const [lista] = await pool.query(
      "SELECT id FROM cambios_diseno WHERE expediente_id = ? AND estado = 'pendiente'",
      [expedienteId]
    );
    const otro = await request(app)
      .post(base)
      .set(autorizacion())
      .send({ descripcion: "Cambio C" });
    const ids = [lista[0].id, otro.body.cambio.id];
    for (const id of ids) await evaluarImpacto(id);
    const respuestas = await Promise.all(
      ids.map((id) =>
        request(app).put(`${base}/${id}`).set(autorizacion()).send({ estado: "aprobado" })
      )
    );
    expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
    const versiones = respuestas.map((r) => r.body.cambio.version_nueva).sort();
    expect(versiones).toEqual([3, 4]);
    expect(await versionVigente()).toBe(4);
  });

  test("liberado, acepta cambios nuevos y su decisión, pero no eliminarlos", async () => {
    const base = `/expedientes-diseno/${expedienteId}`;
    const liberar = await request(app)
      .patch(`${base}/estado`)
      .set(autorizacion())
      .send({
        estado: "aprobado_con_restricciones",
        restricciones_liberacion: "Restricción de prueba",
      });
    expect(liberar.status).toBe(200);

    const nuevo = await request(app)
      .post(`${base}/cambios-diseno`)
      .set(autorizacion())
      .send({ descripcion: "Otro cambio" });
    expect(nuevo.status).toBe(201);
    const ruta = `${base}/cambios-diseno/${nuevo.body.cambio.id}`;
    await evaluarImpacto(nuevo.body.cambio.id);

    const decidir = await request(app).put(ruta).set(autorizacion()).send({ estado: "aprobado" });
    expect(decidir.status).toBe(200);
    expect(decidir.body.cambio.aprobado_por).toBe(usuarioId);

    const eliminar = await request(app).delete(ruta).set(autorizacion());
    expect(eliminar.status).toBe(409);
  });

  test("rechazado, ya no acepta cambios", async () => {
    await pool.query("UPDATE expedientes_diseno SET estado_liberacion = 'rechazado' WHERE id = ?", [
      expedienteId,
    ]);
    const respuesta = await request(app)
      .post(`/expedientes-diseno/${expedienteId}/cambios-diseno`)
      .set(autorizacion())
      .send({ descripcion: "Otro cambio" });
    expect(respuesta.status).toBe(409);
  });
});
